"""Recuentos cíclicos: foto, envío, aprobación con corrección de stock y rechazo con nuevo recuento."""
from decimal import Decimal
from unittest import mock

from rest_framework.test import APITestCase

from alerts.models import Alert, AlertType
from audit.models import AuditLog
from common.testing import make_location, make_member, make_organization, make_product, make_user, make_warehouse
from inventory.models import CountStatus, CycleCount, MovementType, StockItem, StockMovement
from inventory.services import StockSvc
from organizations.models import OrgRole
from warehouses.models import Location, Zone

D = Decimal


class CountCase(APITestCase):
    def setUp(self):
        self.org = make_organization("Acme")
        self.wh = make_warehouse("WH", self.org)
        self.zone = self.wh.zones.get()
        self.loc = make_location(self.wh, "WH-A-01")
        self.product = make_product("SKU-1", self.org)
        self.item = StockItem.objects.create(location=self.loc, product=self.product, on_hand=D("10"))
        self.operator = make_user("op")
        make_member(self.operator, self.org, OrgRole.OPERATOR, {self.wh: OrgRole.OPERATOR})
        self.manager = make_user("mgr")
        make_member(self.manager, self.org, OrgRole.MANAGER, {self.wh: OrgRole.MANAGER})
        self.login(self.operator)

    def login(self, user):
        self.client.force_login(user)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))

    def start(self, code="CC-1", **scope):
        body = {"warehouse": str(self.wh.uuid), "code": code, **(scope or {"zone": str(self.zone.uuid)})}
        return self.client.post("/api/cycle-counts", body, format="json")

    def count(self, code="CC-1"):
        response = self.start(code)
        self.assertEqual(response.status_code, 201, response.content)
        return CycleCount.objects.get(uuid=response.json()["uuid"])

    def submit(self, count, qty):
        line = count.lines.get()
        return self.client.post(
            f"/api/cycle-counts/{count.uuid}/submit", {"quantities": {str(line.uuid): qty}}, format="json"
        )

    def act(self, count, name, user=None, body=None):
        if user:
            self.login(user)
        return self.client.post(f"/api/cycle-counts/{count.uuid}/{name}", body, format="json")


class CountTests(CountCase):
    def test_start_snapshots_expected_stock_and_audits(self):
        count = self.count()
        line = count.lines.get()
        self.assertEqual((line.location, line.product, line.expected_qty, line.counted_qty), (self.loc, self.product, D("10"), None))
        self.assertEqual(AuditLog.objects.get(action="count.start").warehouse, self.wh)

    def test_scope_needs_exactly_one_of_zone_or_aisle_and_some_stock(self):
        self.assertEqual(self.start(zone=str(self.zone.uuid), aisle="A").status_code, 400)
        self.assertEqual(self.client.post(
            "/api/cycle-counts", {"warehouse": str(self.wh.uuid), "code": "X"}, format="json").status_code, 400)
        self.assertEqual(self.start(aisle="Z").status_code, 400)  # sin stock en ese pasillo
        self.loc.aisle = "A"
        self.loc.save()
        self.assertEqual(self.start(aisle="A").status_code, 201)
        self.assertFalse(CycleCount.objects.filter(code="X").exists())

    def test_code_is_unique_per_warehouse(self):
        self.count()
        response = self.start()
        self.assertEqual(response.status_code, 400)
        self.assertIn("code", response.json())

    def test_count_without_differences_auto_approves(self):
        count = self.count()
        self.assertEqual(self.submit(count, "10").status_code, 200)
        count.refresh_from_db()
        self.assertEqual((count.status, count.counted_by, count.approved_by), (CountStatus.APPROVED, self.operator, None))
        self.assertFalse(Alert.objects.exists())
        self.assertEqual(self.submit(count, "10").status_code, 400)  # ya no está OPEN

    def test_submit_needs_every_line_and_only_known_ones(self):
        count = self.count()
        response = self.client.post(f"/api/cycle-counts/{count.uuid}/submit", {"quantities": {}}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn(str(count.lines.get().uuid), response.json()["detail"])
        self.assertEqual(self.submit(count, "-1").status_code, 400)
        count.refresh_from_db()
        self.assertEqual(count.status, CountStatus.OPEN)

    def test_count_differences_wait_and_approve_corrects_stock(self):
        count = self.count()
        self.assertEqual(self.submit(count, "7").status_code, 200)
        count.refresh_from_db()
        self.assertEqual(count.status, CountStatus.PENDING_APPROVAL)
        alert = Alert.objects.get(alert_type=AlertType.COUNT_PENDING_APPROVAL)
        self.assertEqual((alert.target_ref, alert.severity, alert.resolved_at), (str(count.uuid), "WARNING", None))
        self.item.refresh_from_db()
        self.assertEqual(self.item.on_hand, D("10"))
        self.assertEqual(self.act(count, "approve").status_code, 403)  # un operario no aprueba
        self.assertEqual(self.act(count, "approve", self.manager).status_code, 200)
        self.item.refresh_from_db()
        self.assertEqual(self.item.on_hand, D("7"))
        movement = StockMovement.objects.get()
        self.assertEqual((movement.movement_type, movement.quantity), (MovementType.COUNT_CORRECTION, D("3")))
        count.refresh_from_db()
        self.assertEqual((count.status, count.approved_by), (CountStatus.APPROVED, self.manager))
        alert.refresh_from_db()
        self.assertIsNotNone(alert.resolved_at)
        self.assertEqual(self.act(count, "approve").status_code, 400)
        for action in ("count.submit", "count.approve"):
            self.assertEqual(AuditLog.objects.filter(action=action).count(), 1, action)

    def test_approve_increase_adds_stock(self):
        count = self.count()
        self.submit(count, "12")
        self.assertEqual(self.act(count, "approve", self.manager).status_code, 200)
        self.item.refresh_from_db()
        self.assertEqual(self.item.on_hand, D("12"))

    def test_approve_rolls_back_when_a_decrease_is_no_longer_possible(self):
        other = make_location(self.wh, "WH-A-02")
        StockItem.objects.create(location=other, product=self.product, on_hand=D("5"))
        count = self.count()
        for line in count.lines.all():
            line.counted_qty = line.expected_qty - 1
            line.save()
        count.status = CountStatus.PENDING_APPROVAL
        count.save()
        # La reserva llega después de contar: bajar 1 de las 10 reservadas ya no es posible.
        StockItem.objects.filter(pk=self.item.pk).update(reserved=D("10"))
        response = self.act(count, "approve", self.manager)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(sorted(StockItem.objects.values_list("on_hand", flat=True)), [D("5"), D("10")])
        self.assertFalse(StockMovement.objects.exists())
        count.refresh_from_db()
        self.assertEqual(count.status, CountStatus.PENDING_APPROVAL)

    def test_reject_opens_recount(self):
        CycleCount.objects.create(warehouse=self.wh, code="CC-1-R1", zone=self.zone)  # el número de la repetición es el siguiente libre
        count = self.count()
        self.submit(count, "7")
        self.assertEqual(self.act(count, "reject", self.manager, {"reason": " "}).status_code, 400)
        response = self.act(count, "reject", self.manager, {"reason": "Contado mal"})
        self.assertEqual(response.status_code, 200, response.content)
        count.refresh_from_db()
        self.assertEqual((count.status, count.rejection_reason), (CountStatus.REJECTED, "Contado mal"))
        again = CycleCount.objects.get(uuid=response.json()["recount"])
        self.assertEqual((again.code, again.status, again.zone), ("CC-1-R2", CountStatus.OPEN, self.zone))
        self.assertEqual(again.lines.get().expected_qty, D("10"))
        self.assertIsNotNone(Alert.objects.get().resolved_at)
        self.assertEqual(AuditLog.objects.filter(action="count.reject").count(), 1)

    def test_viewer_cannot_start_and_nothing_is_written(self):
        viewer = make_user("view")
        make_member(viewer, self.org, OrgRole.VIEWER, {self.wh: OrgRole.VIEWER})
        self.login(viewer)
        self.assertEqual(self.start().status_code, 403)
        self.assertFalse(CycleCount.objects.exists())
        self.assertFalse(AuditLog.objects.exists())

    def test_overlapping_live_counts_are_400_until_the_first_is_decided(self):
        self.loc.aisle = "A"
        self.loc.save()
        first = self.count()
        self.assertEqual(self.start("CC-2").status_code, 400)  # la misma zona
        self.assertEqual(self.start("CC-3", aisle="A").status_code, 400)  # un pasillo dentro de la zona
        self.submit(first, "7")  # PENDING_APPROVAL sigue contando como vivo
        self.assertEqual(self.start("CC-2").status_code, 400)
        self.act(first, "approve", self.manager)
        self.assertEqual(self.start("CC-2").status_code, 201)
        second = CycleCount.objects.get(code="CC-2")
        self.submit(second, "5")
        self.act(second, "reject", self.manager, {"reason": "No"})  # la repetición no la bloquea el rechazado
        self.assertTrue(CycleCount.objects.filter(code="CC-2-R1", status=CountStatus.OPEN).exists())

    def test_counts_cannot_be_edited_or_deleted(self):
        count = self.count()
        self.assertEqual(self.client.patch(f"/api/cycle-counts/{count.uuid}", {"code": "Y"}, format="json").status_code, 405)
        self.assertEqual(self.client.delete(f"/api/cycle-counts/{count.uuid}").status_code, 405)


class MovedLocationTests(CountCase):
    """F16: aprobar no cambia stock en una ubicación que ya no está en el almacén del recuento."""

    def setUp(self):
        super().setUp()
        # Con 0 unidades la API deja pasar la ubicación, o su zona, a otro almacén con el recuento abierto.
        StockItem.objects.filter(pk=self.item.pk).update(on_hand=D("0"))
        self.other = make_warehouse("W2", self.org)
        self.pending = self.count()
        self.assertEqual(self.submit(self.pending, "5").status_code, 200)

    def move_zone(self):
        # Con otro nombre: W2 ya tiene su zona «Storage» y el nombre es único por almacén.
        Zone.objects.filter(pk=self.zone.pk).update(warehouse=self.other, name="Traída de WH")

    def assert_approval_refused(self):
        # El MANAGER solo lo es del almacén del recuento: no puede crear stock en W2.
        response = self.act(self.pending, "approve", self.manager)
        self.assertEqual(response.status_code, 400, response.content)
        self.item.refresh_from_db()
        self.assertEqual(self.item.on_hand, D("0"))
        self.assertFalse(StockMovement.objects.exists())
        self.pending.refresh_from_db()
        self.assertEqual(self.pending.status, CountStatus.PENDING_APPROVAL)

    def assert_rejected_and_countable_from_w2(self, zone):
        # Sin salida, el recuento seguiría vivo y sus líneas impedirían contar esas ubicaciones desde W2.
        response = self.act(self.pending, "reject", self.manager, {"reason": "Ubicación trasladada"})
        self.assertEqual((response.status_code, response.json()["recount"]), (200, None), response.content)
        self.pending.refresh_from_db()
        self.assertEqual(self.pending.status, CountStatus.REJECTED)
        self.assertIsNotNone(Alert.objects.get().resolved_at)
        admin = make_user("adm")
        make_member(admin, self.org, OrgRole.ADMINISTRATOR)
        self.login(admin)
        response = self.client.post("/api/cycle-counts", {
            "warehouse": str(self.other.uuid), "code": "W2-1", "zone": str(zone.uuid)}, format="json")
        self.assertEqual(response.status_code, 201, response.content)

    def test_location_moved_to_a_zone_of_another_warehouse(self):
        Location.objects.filter(pk=self.loc.pk).update(zone=self.other.zones.get())
        self.assert_approval_refused()
        self.assert_rejected_and_countable_from_w2(self.other.zones.get())

    def test_zone_moved_to_another_warehouse(self):
        self.move_zone()
        self.assert_approval_refused()
        self.assert_rejected_and_countable_from_w2(self.zone)

    def test_a_zone_moved_right_after_the_locations_are_locked_is_refused_too(self):
        # La zona no se bloqueaba con las ubicaciones: un traslado confirmado justo después pasaba la comprobación.
        lock = StockSvc._lock_locations

        def lock_and_move(ids):
            locked = lock(ids)
            self.move_zone()
            return locked

        with mock.patch.object(StockSvc, "_lock_locations", staticmethod(lock_and_move)):
            self.assert_approval_refused()

    def test_a_moved_location_does_not_stop_recounting_what_stays(self):
        other = make_location(self.wh, "WH-A-02")
        StockItem.objects.create(location=other, product=self.product, on_hand=D("3"))
        Location.objects.filter(pk=self.loc.pk).update(zone=self.other.zones.get())
        response = self.act(self.pending, "reject", self.manager, {"reason": "Ubicación trasladada"})
        self.assertEqual(response.status_code, 200, response.content)
        recount = CycleCount.objects.get(uuid=response.json()["recount"])
        self.assertEqual([line.location for line in recount.lines.all()], [other])
