"""Traspasos: validación, reserva, ciclo completo entre almacenes, permisos y cancelación."""
from decimal import Decimal

from django.db import connection
from django.test import skipUnlessDBFeature
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase
from rest_framework.exceptions import ValidationError

from audit.models import AuditLog
from common.errors import DomainError
from common.testing import (
    CommittingTestCase, make_location, make_lot, make_member, make_organization, make_product, make_user,
    make_warehouse, run_race,
)
from inventory.models import MovementType, StockItem, StockMovement, StockPolicy
from inventory.services import StockSvc
from organizations.models import OrgRole
from transfers.api import MAX_LINES
from transfers.models import Transfer, TransferLine, TransferStatus
from transfers.services import TransferSvc

D = Decimal


class TransferCase(APITestCase):
    def setUp(self):
        self.org = make_organization("Acme")
        self.src = make_warehouse("SRC", self.org)
        self.dst = make_warehouse("DST", self.org)
        self.src_loc = make_location(self.src, "SRC-A-01")
        self.dst_loc = make_location(self.dst, "DST-A-01")
        self.product = make_product("SKU-1", self.org)
        self.lot = make_lot(self.product, "L1")
        StockItem.objects.create(location=self.src_loc, product=self.product, lot=self.lot, on_hand=D("10"))
        self.manager = make_user("mgr")  # gestiona el origen y solo ve el destino
        make_member(self.manager, self.org, OrgRole.MANAGER, {self.src: OrgRole.MANAGER, self.dst: OrgRole.VIEWER})
        self.src_op = make_user("src_op")
        make_member(self.src_op, self.org, OrgRole.OPERATOR, {self.src: OrgRole.OPERATOR})
        self.dst_op = make_user("dst_op")
        make_member(self.dst_op, self.org, OrgRole.OPERATOR, {self.dst: OrgRole.OPERATOR})
        self.login(self.manager)

    def login(self, user):
        self.client.force_login(user)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))

    def create(self, qty="4", code="TR-1"):
        return self.client.post("/api/transfers", {
            "code": code, "source_warehouse": str(self.src.uuid), "target_warehouse": str(self.dst.uuid),
            "lines": [{"product": str(self.product.uuid), "quantity": qty, "target_location": str(self.dst_loc.uuid)}],
        }, format="json")

    def transfer(self, qty="4"):
        response = self.create(qty)
        self.assertEqual(response.status_code, 201, response.content)
        return Transfer.objects.get(uuid=response.json()["uuid"])

    def act(self, transfer, name, user=None):
        if user:
            self.login(user)
        return self.client.post(f"/api/transfers/{transfer.uuid}/{name}")

    def source_item(self):
        return StockItem.objects.get(location=self.src_loc)


class TransferTests(TransferCase):
    def test_create_caps_the_number_of_nested_lines(self):
        # Sin tope, cada línea costaba consultas de validación antes de que perform_create comprobase MANAGER.
        line = {"product": str(self.product.uuid), "quantity": "1", "target_location": str(self.dst_loc.uuid)}
        body = {
            "code": "TR-MAX", "source_warehouse": str(self.src.uuid), "target_warehouse": str(self.dst.uuid),
            "lines": [line] * (MAX_LINES + 1),
        }
        with CaptureQueriesContext(connection) as queries:
            response = self.client.post("/api/transfers", body, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["lines"]["non_field_errors"][0].count(str(MAX_LINES)), 1)
        self.assertLess(len(queries), 20)
        self.assertFalse(Transfer.objects.exists())

    def test_validate_does_not_query_per_line(self):
        def validate_queries(transfer):
            with CaptureQueriesContext(connection) as queries:
                self.assertEqual(self.client.get(f"/api/transfers/{transfer.uuid}/validate").status_code, 200)
            return len(queries)

        few = validate_queries(self.transfer("1"))
        line = {"product": str(self.product.uuid), "quantity": "1", "target_location": str(self.dst_loc.uuid)}
        many = self.client.post("/api/transfers", {
            "code": "TR-MANY", "source_warehouse": str(self.src.uuid), "target_warehouse": str(self.dst.uuid),
            "lines": [line] * 20,
        }, format="json")
        self.assertEqual(many.status_code, 201)
        self.assertEqual(validate_queries(Transfer.objects.get(code="TR-MANY")), few)

    def test_listing_transfers_does_not_query_per_line(self):
        def listing_queries():
            with CaptureQueriesContext(connection) as queries:
                self.assertEqual(self.client.get("/api/transfers").status_code, 200)
            return len(queries)

        line = {"product": str(self.product.uuid), "quantity": "1", "target_location": str(self.dst_loc.uuid)}

        def create(code, count):
            body = {"code": code, "source_warehouse": str(self.src.uuid), "target_warehouse": str(self.dst.uuid),
                    "lines": [line] * count}
            self.assertEqual(self.client.post("/api/transfers", body, format="json").status_code, 201)

        create("TR-A", 1)
        few = listing_queries()
        Transfer.objects.all().delete()
        create("TR-B", 6)
        self.assertEqual(listing_queries(), few)

    def test_transfer_records_creator(self):
        response = self.client.post("/api/transfers", {
            "code": "TR-9", "source_warehouse": str(self.src.uuid), "target_warehouse": str(self.dst.uuid),
            "instructions": "Fragile", "created_by": str(self.src_op.uuid), "lines": [],
        }, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        transfer = Transfer.objects.get(uuid=response.json()["uuid"])
        self.assertEqual((transfer.created_by, transfer.instructions), (self.manager, "Fragile"))
        self.assertEqual(response.json()["created_by"], str(self.manager.uuid))
        self.assertIn("created_at", response.json())

    def test_transfer_line_over_available_is_error_and_confirm_is_400(self):
        transfer = self.transfer("11")
        issues = self.client.get(f"/api/transfers/{transfer.uuid}/validate").json()
        self.assertEqual(issues, [{"line": str(transfer.lines.get().uuid), "level": "error", "code": "exceeds_available"}])
        response = self.act(transfer, "confirm")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["issues"][0]["code"], "exceeds_available")
        transfer.refresh_from_db()
        self.assertEqual(transfer.status, TransferStatus.DRAFT)
        self.assertEqual(self.source_item().reserved, 0)

    def test_below_min_is_warning_only(self):
        StockPolicy.objects.create(product=self.product, warehouse=self.src, min_qty=D("8"), max_qty=D("20"))
        transfer = self.transfer("4")
        issues = self.client.get(f"/api/transfers/{transfer.uuid}/validate").json()
        self.assertEqual([(i["level"], i["code"]) for i in issues], [("warning", "below_min")])
        self.assertEqual(self.act(transfer, "confirm").status_code, 200)
        self.assertEqual(self.source_item().reserved, D("4"))

    def test_confirm_twice_reserves_once(self):
        transfer = self.transfer("4")
        self.assertEqual(self.act(transfer, "confirm").status_code, 200)
        self.assertEqual(self.act(transfer, "confirm").status_code, 400)
        self.assertEqual(self.source_item().reserved, D("4"))
        self.assertEqual(transfer.lines.get().reserved_item, self.source_item())
        self.assertEqual(AuditLog.objects.filter(action="transfer.confirm").count(), 1)

    def test_full_cycle_moves_stock_between_warehouses(self):
        transfer = self.transfer("4")
        self.act(transfer, "confirm")
        self.assertEqual(self.act(transfer, "pick-up", self.src_op).status_code, 200)
        self.assertEqual(self.source_item().on_hand, D("6"))
        self.assertEqual(self.source_item().reserved, 0)
        self.assertEqual(self.act(transfer, "pick-up").status_code, 400)
        self.assertEqual(self.act(transfer, "receive", self.dst_op).status_code, 200)
        self.assertEqual(self.act(transfer, "receive").status_code, 400)
        arrived = StockItem.objects.get(location=self.dst_loc)
        self.assertEqual((arrived.on_hand, arrived.lot), (D("4"), self.lot))
        types = list(StockMovement.objects.order_by("id").values_list("movement_type", flat=True))
        self.assertEqual(types, [MovementType.TRANSFER_OUT, MovementType.TRANSFER_IN])
        transfer.refresh_from_db()
        self.assertEqual(transfer.status, TransferStatus.RECEIVED)
        for action in ("transfer.confirm", "transfer.pick_up", "transfer.receive"):
            self.assertEqual(AuditLog.objects.filter(action=action).count(), 1, action)
        self.assertEqual(AuditLog.objects.get(action="transfer.receive").warehouse, self.dst)

    def test_cancel_releases_reservation(self):
        transfer = self.transfer("4")
        self.act(transfer, "confirm")
        self.assertEqual(self.act(transfer, "cancel").status_code, 200)
        self.assertEqual(self.source_item().reserved, 0)
        transfer.refresh_from_db()
        self.assertEqual(transfer.status, TransferStatus.CANCELLED)
        self.assertEqual(self.act(transfer, "cancel").status_code, 400)
        self.assertEqual(self.source_item().reserved, 0)

    def test_cancel_from_draft_ok_and_from_in_transit_is_400(self):
        draft = self.transfer("1")
        self.assertEqual(self.act(draft, "cancel").status_code, 200)
        moving = Transfer.objects.get(uuid=self.create("2", code="TR-2").json()["uuid"])
        self.act(moving, "confirm")
        self.act(moving, "pick-up", self.src_op)
        self.assertEqual(self.act(moving, "cancel", self.manager).status_code, 400)

    def test_target_operator_sees_but_cannot_confirm(self):
        transfer = self.transfer("4")
        self.login(self.dst_op)
        self.assertEqual(self.client.get(f"/api/transfers/{transfer.uuid}").status_code, 200)
        self.assertEqual(len(self.client.get("/api/transfers").json()["results"]), 1)
        self.assertEqual(self.act(transfer, "confirm").status_code, 403)
        self.assertEqual(self.act(transfer, "cancel").status_code, 403)
        self.assertEqual(self.act(transfer, "pick-up").status_code, 403)
        self.assertEqual(self.client.get(f"/api/transfers/{transfer.uuid}/validate").status_code, 403)
        # Y quien solo opera el origen no puede recibir.
        self.act(transfer, "confirm", self.manager)
        self.act(transfer, "pick-up", self.src_op)
        self.assertEqual(self.act(transfer, "receive").status_code, 403)

    def test_a_user_with_neither_warehouse_does_not_see_it(self):
        transfer = self.transfer("4")
        outsider = make_user("out")
        make_member(outsider, self.org, OrgRole.OPERATOR, {make_warehouse("OTH", self.org): OrgRole.OPERATOR})
        self.login(outsider)
        self.assertEqual(self.client.get(f"/api/transfers/{transfer.uuid}").status_code, 404)

    def test_operator_of_the_source_cannot_create(self):
        make_member(user := make_user("both"), self.org, OrgRole.MANAGER, {self.src: OrgRole.OPERATOR, self.dst: OrgRole.VIEWER})
        self.login(user)
        self.assertEqual(self.create().status_code, 403)
        self.assertFalse(Transfer.objects.exists())

    def test_warehouses_must_differ_and_code_is_unique_per_source_warehouse(self):
        body = {"code": "TR-9", "source_warehouse": str(self.src.uuid), "target_warehouse": str(self.src.uuid), "lines": []}
        self.assertEqual(self.client.post("/api/transfers", body, format="json").status_code, 400)
        self.transfer()
        response = self.create()
        self.assertEqual(response.status_code, 400)
        self.assertIn("code", response.json())
        # El mismo código desde otro origen es otro traspaso.
        Transfer.objects.create(organization=self.org, code="TR-1", source_warehouse=self.dst, target_warehouse=self.src)

    def test_lines_must_target_the_target_warehouse_and_only_edit_while_draft(self):
        wrong = self.client.post("/api/transfers", {
            "code": "TR-3", "source_warehouse": str(self.src.uuid), "target_warehouse": str(self.dst.uuid),
            "lines": [{"product": str(self.product.uuid), "quantity": "1", "target_location": str(self.src_loc.uuid)}],
        }, format="json")
        self.assertEqual(wrong.status_code, 400)
        self.assertIn("target_location", wrong.json()["lines"][0])
        transfer = self.transfer("4")
        url = f"/api/transfers/{transfer.uuid}"
        lines = [{"product": str(self.product.uuid), "quantity": "2", "target_location": str(self.dst_loc.uuid)}]
        self.assertEqual(self.client.patch(url, {"lines": lines}, format="json").status_code, 200)
        self.assertEqual(transfer.lines.get().quantity, D("2"))
        self.act(transfer, "confirm")
        self.assertEqual(self.client.patch(url, {"lines": lines}, format="json").status_code, 400)
        self.assertEqual(self.client.delete(url).status_code, 400)

    def test_service_uses_the_given_movement_types(self):
        # Los traspasos reutilizan StockSvc; sin la palabra clave el movimiento seguiría siendo ENTRY/EXIT.
        stock = StockSvc()
        user = make_user("x")
        entry = stock.register_entry(
            warehouse=self.dst, sku="SKU-1", quantity=D("1"), location=self.dst_loc, actor=user,
            movement_type=MovementType.TRANSFER_IN,
        )
        self.assertEqual(entry.movement_type, MovementType.TRANSFER_IN)


class TransferImmutabilityTests(TransferCase):
    def test_patch_or_delete_of_a_confirmed_transfer_is_400_and_changes_nothing(self):
        transfer = self.transfer("4")
        self.act(transfer, "confirm")
        url = f"/api/transfers/{transfer.uuid}"
        self.assertEqual(self.client.patch(url, {"carrier": "X"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"target_warehouse": str(self.src.uuid)}, format="json").status_code, 400)
        self.assertEqual(self.client.delete(url).status_code, 400)
        transfer.refresh_from_db()
        self.assertEqual((transfer.carrier, transfer.target_warehouse, transfer.status), ("", self.dst, TransferStatus.CONFIRMED))

    def test_update_and_delete_recheck_the_status_on_the_locked_row(self):
        from unittest import mock

        from transfers.api import TransferViewSet

        transfer = self.transfer("4")
        url = f"/api/transfers/{transfer.uuid}"
        original = TransferViewSet.get_object

        def get_then_confirm(view):
            obj = original(view)  # lo lee en DRAFT y, antes de escribir, otra petición lo confirma
            Transfer.objects.filter(pk=obj.pk).update(status=TransferStatus.CONFIRMED)
            return obj

        with mock.patch.object(TransferViewSet, "get_object", get_then_confirm):
            self.assertEqual(self.client.patch(url, {"carrier": "X"}, format="json").status_code, 400)
            self.assertEqual(self.client.delete(url).status_code, 400)
        transfer.refresh_from_db()
        self.assertEqual((transfer.carrier, transfer.status), ("", TransferStatus.CONFIRMED))

    def test_changing_the_target_warehouse_revalidates_existing_lines(self):
        transfer = self.transfer("4")
        third = make_warehouse("THR", self.org)
        make_member(user := make_user("all"), self.org, OrgRole.ADMINISTRATOR)
        self.login(user)
        response = self.client.patch(f"/api/transfers/{transfer.uuid}", {"target_warehouse": str(third.uuid)}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("target_location", response.json()["lines"][0])

    def test_confirm_rechecks_that_target_locations_are_in_the_target_warehouse(self):
        transfer = self.transfer("4")
        transfer.lines.update(target_location=self.src_loc)
        self.assertEqual(self.act(transfer, "confirm").status_code, 400)
        self.assertEqual(self.source_item().reserved, 0)


@skipUnlessDBFeature("has_select_for_update")
class TransferConcurrencyTests(CommittingTestCase):
    def test_confirm_against_an_exit_never_reserves_more_than_available(self):
        org = make_organization("Acme")
        src, dst = make_warehouse("SRC", org), make_warehouse("DST", org)
        loc = make_location(src, "SRC-A-01")
        product = make_product("SKU-1", org)
        item = StockItem.objects.create(location=loc, product=product, on_hand=D("10"))
        user = make_user()
        transfer = Transfer.objects.create(organization=org, code="TR-1", source_warehouse=src, target_warehouse=dst)
        TransferLine.objects.create(
            transfer=transfer, product=product, quantity=D("8"), target_location=make_location(dst, "DST-A-01")
        )

        def exit_():
            return StockSvc().register_exit(warehouse=src, sku="SKU-1", quantity=D("5"), actor=user)

        # 8 + 5 > 10: solo cabe una. El rechazo de confirm es un ValidationError (o DomainError al reservar).
        results = run_race(lambda: TransferSvc().confirm(transfer, user), exit_)
        failures = [r for r in results if isinstance(r, Exception)]
        self.assertEqual(len(failures), 1, results)
        self.assertIsInstance(failures[0], (ValidationError, DomainError))
        item.refresh_from_db()
        self.assertLessEqual(item.reserved, item.on_hand)
        confirmed = not isinstance(results[0], Exception)
        self.assertEqual((item.on_hand, item.reserved), (D("10"), D("8")) if confirmed else (D("5"), D("0")))
