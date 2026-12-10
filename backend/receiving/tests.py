"""Recepciones: líneas anidadas, confirmar con entradas de stock e incidencias."""
import time
from datetime import date, timedelta
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import connection, transaction
from django.test import skipUnlessDBFeature
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APITestCase

from audit.models import AuditLog
from common.errors import DomainError

from catalog.models import Lot
from common.testing import (
    CommittingTestCase, make_location, make_lot, make_member, make_organization, make_product, make_user,
    make_warehouse,
)
from inventory.models import MovementType, StockItem, StockMovement
from inventory.services import StockSvc
from organizations.models import OrgRole
from receiving.api import MAX_LINES
from receiving.models import INCIDENT_REASON_MAX_LENGTH, Reception, ReceptionStatus
from receiving.services import ReceptionSvc
from warehouses.models import Dock

D = Decimal


class ReceptionCase(APITestCase):
    def setUp(self):
        self.org = make_organization("Acme")
        self.wh = make_warehouse("W1", self.org)
        self.other = make_warehouse("W2", self.org)
        self.loc = make_location(self.wh, "W1-A-01")
        self.loc2 = make_location(self.wh, "W1-A-02")
        self.foreign_loc = make_location(self.other, "W2-A-01")
        self.p1 = make_product("SKU-1", self.org)
        self.p2 = make_product("SKU-2", self.org)
        self.user = make_user("op")
        make_member(self.user, self.org, OrgRole.OPERATOR, {self.wh: OrgRole.OPERATOR, self.other: OrgRole.OPERATOR})
        self.client.force_login(self.user)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))

    def create(self, code="RC-1", **extra):
        body = {
            "warehouse": str(self.wh.uuid), "code": code, "expected_at": "2026-12-01T10:00:00Z",
            "lines": [
                {"product": str(self.p1.uuid), "expected_qty": "10"},
                {"product": str(self.p2.uuid), "expected_qty": "5"},
            ],
            **extra,
        }
        return self.client.post("/api/receptions", body, format="json")

    def confirm_body(self, reception, qty1="10", qty2="0"):
        l1, l2 = reception.lines.order_by("id")
        return {"lines": [
            {"line": str(l1.uuid), "received_qty": qty1, "lot_code": "L1", "expires_at": (timezone.localdate() + timedelta(days=365)).isoformat(),
             "putaway_location": str(self.loc.uuid)},
            {"line": str(l2.uuid), "received_qty": qty2, "putaway_location": str(self.loc2.uuid)},
        ]}


class ReceptionTests(ReceptionCase):
    def test_create_caps_the_number_of_nested_lines(self):
        # Sin tope, cada línea costaba varias consultas de validación antes de comprobar el rol.
        line = {"product": str(self.p1.uuid), "expected_qty": "1"}
        body = {
            "warehouse": str(self.wh.uuid), "code": "RC-MAX", "expected_at": "2026-12-01T10:00:00Z",
            "lines": [line] * (MAX_LINES + 1),
        }
        with CaptureQueriesContext(connection) as queries:
            response = self.client.post("/api/receptions", body, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["lines"]["non_field_errors"][0].count(str(MAX_LINES)), 1)
        self.assertLess(len(queries), 20)
        self.assertFalse(Reception.objects.exists())

    def test_listing_receptions_does_not_query_per_line(self):
        def listing_queries():
            with CaptureQueriesContext(connection) as queries:
                self.assertEqual(self.client.get("/api/receptions").status_code, 200)
            return len(queries)

        self.create("RC-A", lines=[{"product": str(self.p1.uuid), "expected_qty": "1", "putaway_location": str(self.loc.uuid)}])
        few = listing_queries()
        self.create("RC-B", lines=[
            {"product": str(p.uuid), "expected_qty": "1", "putaway_location": str(self.loc.uuid)}
            for p in (self.p1, self.p2) * 3
        ])
        self.assertEqual(listing_queries(), few)

    def test_confirm_reception_creates_entries_per_line(self):
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        response = self.client.post(
            f"/api/receptions/{reception.uuid}/confirm", self.confirm_body(reception, "10", "5"), format="json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "RECEIVED")
        self.assertEqual(StockItem.objects.get(location=self.loc, lot__lot_code="L1").on_hand, D("10"))
        self.assertEqual(StockItem.objects.get(location=self.loc2).on_hand, D("5"))
        self.assertEqual(StockMovement.objects.filter(movement_type=MovementType.ENTRY).count(), 2)
        self.assertEqual(AuditLog.objects.filter(action="reception.confirm", warehouse=self.wh).count(), 1)

    def test_confirm_sets_received_at_and_by(self):
        reception = Reception.objects.get(uuid=self.create(asn="ASN-1", carrier="DHL").json()["uuid"])
        self.assertEqual((reception.asn, reception.carrier, reception.received_at), ("ASN-1", "DHL", None))
        response = self.client.post(
            f"/api/receptions/{reception.uuid}/confirm", self.confirm_body(reception, "10", "5"), format="json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        reception.refresh_from_db()
        self.assertEqual(reception.received_by, self.user)
        self.assertIsNotNone(reception.received_at)
        self.assertEqual(response.json()["received_by"], str(self.user.uuid))

    def test_zero_lines_are_skipped_and_double_confirm_is_400(self):
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        body = self.confirm_body(reception, "10", "0")
        self.assertEqual(self.client.post(f"/api/receptions/{reception.uuid}/confirm", body, format="json").status_code, 200)
        self.assertEqual(StockMovement.objects.count(), 1)
        again = self.client.post(f"/api/receptions/{reception.uuid}/confirm", body, format="json")
        self.assertEqual(again.status_code, 400)
        self.assertEqual(StockMovement.objects.count(), 1)

    def test_confirm_rejects_a_line_of_another_reception_and_writes_nothing(self):
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        other = Reception.objects.get(uuid=self.create("RC-2").json()["uuid"])
        body = self.confirm_body(other)
        response = self.client.post(f"/api/receptions/{reception.uuid}/confirm", body, format="json")
        self.assertEqual(response.status_code, 400)
        reception.refresh_from_db()
        self.assertEqual(reception.status, ReceptionStatus.EXPECTED)
        self.assertFalse(StockMovement.objects.exists())

    def test_confirm_caps_the_number_of_lines_before_resolving_any(self):
        # Sin tope, miles de líneas ocupaban un worker con dos consultas por línea.
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        line = self.confirm_body(reception)["lines"][0]
        url = f"/api/receptions/{reception.uuid}/confirm"
        with CaptureQueriesContext(connection) as queries:
            response = self.client.post(url, {"lines": [line] * (MAX_LINES + 1)}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["lines"]["non_field_errors"][0].count(str(MAX_LINES)), 1)
        self.assertLess(len(queries), 20)
        empty = self.client.post(url, {"lines": []}, format="json")
        self.assertEqual(empty.status_code, 400)
        self.assertIn("lines", empty.json())

    def test_confirm_rejects_a_repeated_line_without_resolving_any(self):
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        line = self.confirm_body(reception)["lines"][0]
        with CaptureQueriesContext(connection) as queries:
            response = self.client.post(
                f"/api/receptions/{reception.uuid}/confirm", {"lines": [line] * MAX_LINES}, format="json"
            )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"lines": ["Cada línea debe aparecer una sola vez."]})
        # Solo la sesión, la pertenencia y la recepción: ninguna línea ni ubicación se consulta.
        self.assertLess(len(queries), 10)

    def test_confirm_rejects_the_same_line_written_in_another_form(self):
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        line = self.confirm_body(reception)["lines"][0]
        upper = {**line, "line": line["line"].upper()}
        response = self.client.post(f"/api/receptions/{reception.uuid}/confirm", {"lines": [line, upper]}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"lines": ["Cada línea debe aparecer una sola vez."]})

    def test_confirm_rejects_a_past_expiry_and_changes_nothing(self):
        # F18: una fecha pasada en el lote de la entrada lo dejaba caducado en todos los almacenes.
        make_lot(self.p1, "L1")
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        body = self.confirm_body(reception)
        body["lines"][0]["expires_at"] = "2000-01-01"
        response = self.client.post(f"/api/receptions/{reception.uuid}/confirm", body, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("expires_at", response.json()["lines"]["0"])
        self.assertIsNone(Lot.objects.get(lot_code="L1").expires_at)
        self.assertFalse(StockMovement.objects.exists())

    def test_an_operator_cannot_fix_the_expiry_of_a_lot_stocked_in_another_warehouse_by_confirming(self):
        lot = make_lot(self.p1, "L1")
        StockItem.objects.create(location=self.foreign_loc, product=self.p1, lot=lot, on_hand=D("5"))
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        response = self.client.post(
            f"/api/receptions/{reception.uuid}/confirm", self.confirm_body(reception, "1", "0"), format="json"
        )
        self.assertEqual(response.status_code, 400)
        lot.refresh_from_db()
        self.assertIsNone(lot.expires_at)
        reception.refresh_from_db()
        self.assertEqual(reception.status, ReceptionStatus.EXPECTED)

    def test_confirm_into_a_location_of_another_warehouse_is_400(self):
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        body = self.confirm_body(reception)
        body["lines"][0]["putaway_location"] = str(self.foreign_loc.uuid)
        self.assertEqual(self.client.post(f"/api/receptions/{reception.uuid}/confirm", body, format="json").status_code, 400)
        self.assertFalse(StockMovement.objects.exists())

    def test_incident_reason_has_a_length_cap(self):
        # Sin tope, el motivo se guardaba entero y volvía en cada lista y detalle de recepciones.
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        url = f"/api/receptions/{reception.uuid}/incident"
        too_long = "x" * (INCIDENT_REASON_MAX_LENGTH + 1)
        self.assertEqual(self.client.post(url, {"reason": too_long}, format="json").status_code, 400)
        with self.assertRaises(DomainError):
            ReceptionSvc().report_incident(reception, too_long, self.user)
        reception.refresh_from_db()
        self.assertEqual((reception.status, reception.incident_reason), (ReceptionStatus.EXPECTED, ""))
        reception.incident_reason = too_long
        with self.assertRaises(ValidationError):
            reception.full_clean(exclude=["supplier", "dock", "received_by"])
        exact = "x" * INCIDENT_REASON_MAX_LENGTH
        self.assertEqual(self.client.post(url, {"reason": exact}, format="json").status_code, 200)

    def test_incident_needs_a_reason_and_only_from_expected(self):
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        url = f"/api/receptions/{reception.uuid}/incident"
        self.assertEqual(self.client.post(url, {"reason": "  "}, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {"reason": "Damaged pallet"}, format="json").status_code, 200)
        reception.refresh_from_db()
        self.assertEqual((reception.status, reception.incident_reason), (ReceptionStatus.INCIDENT, "Damaged pallet"))
        self.assertEqual(AuditLog.objects.filter(action="reception.incident").count(), 1)
        self.assertEqual(self.client.post(url, {"reason": "again"}, format="json").status_code, 400)
        self.assertEqual(
            self.client.post(f"/api/receptions/{reception.uuid}/confirm", self.confirm_body(reception), format="json")
            .status_code, 400,
        )

    def test_code_is_unique_per_warehouse_and_reported_on_code(self):
        self.create()
        response = self.create()
        self.assertEqual(response.status_code, 400)
        self.assertIn("code", response.json())
        self.assertEqual(Reception.objects.count(), 1)

    def test_dock_must_be_inbound_and_in_the_same_warehouse(self):
        good = Dock.objects.create(warehouse=self.wh, code="D1", direction="INBOUND")
        out = Dock.objects.create(warehouse=self.wh, code="D2", direction="OUTBOUND")
        elsewhere = Dock.objects.create(warehouse=self.other, code="D3", direction="INBOUND")
        for dock in (out, elsewhere):
            self.assertIn("dock", self.create(dock=str(dock.uuid)).json())
        self.assertEqual(self.create(dock=str(good.uuid)).status_code, 201)

    def test_lines_are_replaced_only_while_expected_and_must_be_in_the_warehouse(self):
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        url = f"/api/receptions/{reception.uuid}"
        lines = [{"product": str(self.p1.uuid), "expected_qty": "3", "putaway_location": str(self.loc.uuid)}]
        self.assertEqual(self.client.patch(url, {"lines": lines}, format="json").status_code, 200)
        self.assertEqual(list(reception.lines.values_list("expected_qty", flat=True)), [D("3")])
        bad = [{**lines[0], "putaway_location": str(self.foreign_loc.uuid)}]
        response = self.client.patch(url, {"lines": bad}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("putaway_location", response.json()["lines"][0])
        self.client.post(f"{url}/incident", {"reason": "x"}, format="json")
        self.assertEqual(self.client.patch(url, {"lines": lines}, format="json").status_code, 400)
        self.assertEqual(self.client.delete(url).status_code, 400)

    def test_viewer_cannot_confirm(self):
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        viewer = make_user("viewer")
        make_member(viewer, self.org, OrgRole.VIEWER, {self.wh: OrgRole.VIEWER})
        self.client.force_login(viewer)
        url = f"/api/receptions/{reception.uuid}"
        self.assertEqual(self.client.post(f"{url}/confirm", self.confirm_body(reception), format="json").status_code, 403)
        self.assertEqual(self.client.post(f"{url}/incident", {"reason": "x"}, format="json").status_code, 403)


class ReceptionLotExpiryTests(ReceptionCase):
    def test_confirming_an_existing_lot_with_another_expiry_is_400_and_changes_nothing(self):
        make_lot(self.p1, "L1", date(2026, 6, 1))
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        response = self.client.post(
            f"/api/receptions/{reception.uuid}/confirm", self.confirm_body(reception, "10", "5"), format="json"
        )
        self.assertEqual(response.status_code, 400, response.content)
        reception.refresh_from_db()
        self.assertEqual(reception.status, ReceptionStatus.EXPECTED)
        self.assertFalse(StockItem.objects.exists())


@skipUnlessDBFeature("has_select_for_update")
class ReceptionConcurrencyTests(CommittingTestCase):
    def test_confirm_locks_every_location_before_the_lot(self):
        """Otra entrada retiene la ubicación B y después rellena la caducidad del lote: la recepción
        (A con ese lote, B) no puede haber bloqueado ya el lote, o se interbloquean."""
        import threading

        org = make_organization()
        wh = make_warehouse("W1", org)
        loc_a, loc_b = make_location(wh, "W1-A-01"), make_location(wh, "W1-A-02")
        p1, p2 = make_product("SKU-1", org), make_product("SKU-2", org)
        make_lot(p1, "L1")  # sin caducidad: la entrada que la trae bloquea el lote
        user = make_user()
        reception = Reception.objects.create(warehouse=wh, code="RC-1", expected_at=timezone.now())
        l1 = reception.lines.create(product=p1, expected_qty=D("1"))
        l2 = reception.lines.create(product=p2, expected_qty=D("1"))
        expires = date(2030, 1, 1)
        b_locked, results = threading.Event(), []

        def entry_at_b():
            try:
                with transaction.atomic():
                    StockSvc()._lock_locations([loc_b.pk])
                    b_locked.set()
                    time.sleep(0.5)  # la recepción avanza mientras B sigue retenida
                    StockSvc().register_entry(
                        warehouse=wh, sku="SKU-1", quantity=D("1"), location=loc_b, actor=user,
                        lot_code="L1", expires_at=expires,
                    )
                results.append("entry")
            except Exception as exc:
                results.append(repr(exc))
            finally:
                connection.close()

        def confirm():
            try:
                b_locked.wait(5)
                ReceptionSvc().confirm(reception, [
                    {"line": l1, "received_qty": D("1"), "lot_code": "L1", "expires_at": expires,
                     "putaway_location": loc_a},
                    {"line": l2, "received_qty": D("1"), "lot_code": "", "expires_at": None,
                     "putaway_location": loc_b},
                ], user)
                results.append("reception")
            except Exception as exc:
                results.append(repr(exc))
            finally:
                connection.close()

        threads = [threading.Thread(target=entry_at_b), threading.Thread(target=confirm)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(sorted(results), ["entry", "reception"])
        self.assertEqual(StockItem.objects.get(location=loc_a, lot__lot_code="L1").on_hand, D("1"))


class ReceptionImmutabilityTests(ReceptionCase):
    def test_patch_of_a_received_reception_is_400_and_changes_nothing(self):
        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        self.client.post(f"/api/receptions/{reception.uuid}/confirm", self.confirm_body(reception), format="json")
        url = f"/api/receptions/{reception.uuid}"
        self.assertEqual(self.client.patch(url, {"code": "NEW"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"warehouse": str(self.other.uuid)}, format="json").status_code, 400)
        reception.refresh_from_db()
        self.assertEqual((reception.code, reception.warehouse, reception.status), ("RC-1", self.wh, ReceptionStatus.RECEIVED))

    def test_update_and_delete_recheck_the_status_on_the_locked_row(self):
        from unittest import mock

        from receiving.api import ReceptionViewSet

        reception = Reception.objects.get(uuid=self.create().json()["uuid"])
        url = f"/api/receptions/{reception.uuid}"
        original = ReceptionViewSet.get_object

        def get_then_receive(view):
            obj = original(view)
            Reception.objects.filter(pk=obj.pk).update(status=ReceptionStatus.RECEIVED)
            return obj

        with mock.patch.object(ReceptionViewSet, "get_object", get_then_receive):
            self.assertEqual(self.client.patch(url, {"code": "NEW"}, format="json").status_code, 400)
            self.assertEqual(self.client.delete(url).status_code, 400)
        reception.refresh_from_db()
        self.assertEqual((reception.code, reception.status), ("RC-1", ReceptionStatus.RECEIVED))
