"""Crea una organización de demostración con datos coherentes para probar la app.

Todo el stock pasa por los servicios (StockSvc, OrderService, TransferSvc, CountSvc...), así que
las reservas, los movimientos y la auditoría cuadran como en producción.
"""
from datetime import timedelta
from decimal import Decimal
from uuid import UUID

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from accounts.models import User
from catalog.models import Category, Product, Supplier
from inventory.counts import CountSvc
from inventory.models import StockPolicy
from inventory.services import StockSvc
from orders.models import Order, OrderLine
from orders.services import OrderService
from organizations.models import Invitation, InvitationStatus, Membership, Organization, OrganizationSettings, OrgRole
from receiving.models import Reception, ReceptionLine
from receiving.services import ReceptionSvc
from reports.models import Frequency, Report, ScheduledExport
from staff.models import OrganizationStatus
from staff.plans import Plan
from transfers.models import Transfer, TransferLine
from transfers.services import TransferSvc
from warehouses.models import Dock, DockDirection, Location, Warehouse, Zone, ZoneType

# Fijo para que una segunda ejecución reconozca la organización y no duplique nada.
DEMO_ORGANIZATION_UUID = UUID("00000000-0000-4000-8000-00000000d3a0")

# (código, nombre, ciudad, color)
WAREHOUSES = [("MAD-01", "Coslada", "Madrid", 0), ("BCN-02", "Zona Franca", "Barcelona", 1)]
# (sku, nombre, categoría, coste, unidades por palé, peso unitario kg)
PRODUCTS = [
    ("LEC-001", "Leche entera 1 L", "Lácteos", "0.85", 600, "1.050"),
    ("YOG-002", "Yogur natural pack 4", "Lácteos", "1.20", 480, "0.520"),
    ("ARR-003", "Arroz redondo 1 kg", "Despensa", "1.35", 720, "1.020"),
    ("PAS-004", "Pasta macarrón 500 g", "Despensa", "0.90", 900, "0.510"),
    ("ACE-005", "Aceite de oliva 1 L", "Despensa", "6.40", 360, "0.920"),
    ("AGU-006", "Agua mineral 1,5 L", "Bebidas", "0.35", 504, "1.530"),
    ("ZUM-007", "Zumo de naranja 1 L", "Bebidas", "1.10", 480, "1.040"),
    ("GAL-008", "Galletas María 800 g", "Despensa", "1.75", 420, "0.810"),
]
# Ubicaciones visibles de cada almacén, por zona (tipo, nombre).
ZONES = [
    (ZoneType.RECEPTION, "Recepción", ["R01-1"]),
    (ZoneType.STORAGE, "Almacenaje", ["A01-1", "A01-2", "A02-1", "A02-2"]),
    (ZoneType.PICKING, "Picking", ["P01-1", "P01-2"]),
]


class Command(BaseCommand):
    help = "Crea la organización de demostración (idempotente) y da acceso de administrador a un correo."

    def add_arguments(self, parser):
        parser.add_argument("--email", required=True, help="correo de quien administrará la demo")

    def handle(self, *args, email, **options):
        with transaction.atomic():
            existing = Organization.objects.filter(uuid=DEMO_ORGANIZATION_UUID).first()
            if existing:
                # Los datos no se vuelven a sembrar, pero el acceso sí: la invitación caduca a los 30 días.
                self._access(existing, email, self._actor())
                self.stdout.write(f"La organización de demostración ya existe; acceso de administrador asegurado para {email}.")
                return
            org = self._organization()
            actor = self._actor()
            self._access(org, email, actor)
            warehouses = [self._warehouse(org, *spec) for spec in WAREHOUSES]
            products = self._catalog(org, warehouses)
            self._stock(warehouses, actor)
            self._documents(org, warehouses, products, actor)
        self.stdout.write(f"Demostración creada. Acceso de administrador para {email}.")

    @staticmethod
    def _organization():
        org = Organization.objects.create(uuid=DEMO_ORGANIZATION_UUID, name="Demo Logística")
        OrganizationSettings.objects.create(organization=org, trade_name="Demo Logística", city="Madrid")
        # La señal la abre en prueba con el plan básico; la demo necesita dos almacenes.
        account = org.account
        account.plan, account.status, account.trial_ends_on = Plan.PROFESSIONAL, OrganizationStatus.ACTIVE, None
        account.save(update_fields=["plan", "status", "trial_ends_on"])
        return org

    @staticmethod
    def _actor():
        """Usuario técnico que firma las invitaciones y los movimientos de la demo."""
        actor, created = User.objects.get_or_create(username="demo-seed", defaults={"first_name": "Equipo", "last_name": "Demo"})
        if created:
            actor.set_unusable_password()
            actor.save(update_fields=["password"])
        # No es una persona: no debe salir en Personas ni ocupar plaza del plan (las demos antiguas lo tenían).
        Membership.objects.filter(user=actor).delete()
        return actor

    @staticmethod
    def _access(org, email, actor):
        """Quien pide la demo entra como administrador: membresía si ya existe, invitación viva si no."""
        user = User.objects.filter(email__iexact=email).first()
        if user:
            # update_or_create: si ya era miembro con otro rol, también pasa a administrador.
            Membership.objects.update_or_create(user=user, organization=org, defaults={"role": OrgRole.ADMINISTRATOR})
            return
        pending = Invitation.objects.filter(organization=org, email__iexact=email, status=InvitationStatus.PENDING).first()
        if pending and pending.expires_at > timezone.now():
            return
        if pending:
            # La caducada sigue PENDING y chocaría con la restricción de una viva por correo.
            pending.status = InvitationStatus.REVOKED
            pending.save(update_fields=["status"])
        # Se acepta sola en el primer acceso con ese correo.
        Invitation.objects.create(
            organization=org, email=email, role=OrgRole.ADMINISTRATOR, invited_by=actor,
            expires_at=timezone.now() + timedelta(days=30),
        )

    @staticmethod
    def _warehouse(org, code, name, city, color):
        warehouse = Warehouse.objects.create(
            organization=org, code=code, name=name, city=city, color_index=color,
            layout={"aislesCount": 2, "racksPerAisle": 4, "pickingRows": 1, "pickingCols": 2},
        )
        for zone_type, zone_name, visible in ZONES:
            zone = Zone.objects.create(warehouse=warehouse, zone_type=zone_type, name=zone_name)
            for label in visible:
                # `aisle` es lo que agrupa un recuento por pasillo.
                Location.objects.create(
                    zone=zone, code=f"{code}-{label}", aisle=label.split("-")[0], level=label.split("-")[1],
                    max_weight_kg=Decimal("1000"), volume_m3=Decimal("2.5"),
                )
        Dock.objects.create(warehouse=warehouse, code="IN-1", direction=DockDirection.INBOUND)
        Dock.objects.create(warehouse=warehouse, code="OUT-1", direction=DockDirection.OUTBOUND)
        return warehouse

    @staticmethod
    def _catalog(org, warehouses):
        supplier = Supplier.objects.create(organization=org, name="Distribuciones Ibéricas")
        categories = {name: Category.objects.create(organization=org, name=name) for name in {p[2] for p in PRODUCTS}}
        products = {}
        for sku, name, category, cost, pallet, weight in PRODUCTS:
            product = Product.objects.create(
                organization=org, sku=sku, name=name, category=categories[category], supplier=supplier,
                unit_cost=Decimal(cost), units_per_pallet=pallet, unit_weight_kg=Decimal(weight),
            )
            products[sku] = product
            for warehouse in warehouses:
                StockPolicy.objects.create(
                    product=product, warehouse=warehouse, min_qty=Decimal("50"), max_qty=Decimal("1000")
                )
        return products

    @staticmethod
    def _stock(warehouses, actor):
        svc, today = StockSvc(), timezone.localdate()
        for warehouse in warehouses:
            storage = list(Location.objects.filter(zone__warehouse=warehouse, zone__zone_type=ZoneType.STORAGE).order_by("code"))
            for i, (sku, *_rest) in enumerate(PRODUCTS):
                # Un producto con lote caducado y otro que caduca pronto, para las alertas. El caducado no lo pide
                # ningún pedido: un lote caducado ya no se reserva.
                expires = {7: today - timedelta(days=5), 1: today + timedelta(days=10)}.get(i, today + timedelta(days=180))
                svc.register_entry(
                    warehouse=warehouse, sku=sku, quantity=Decimal(120 + 30 * i), location=storage[i % len(storage)],
                    actor=actor, lot_code=f"L{warehouse.code[:3]}-{i + 1:02}", expires_at=expires, reference="CARGA-INICIAL",
                )

    @staticmethod
    def _documents(org, warehouses, products, actor):
        mad, bcn = warehouses
        now = timezone.now()
        mad_storage = Location.objects.filter(zone__warehouse=mad, zone__zone_type=ZoneType.STORAGE).order_by("code")
        # Recepciones: una confirmada (entra stock), una esperada y una con incidencia.
        supplier = Supplier.objects.get(organization=org)
        dock = Dock.objects.get(warehouse=mad, direction=DockDirection.INBOUND)
        received, expected, incident = (
            Reception.objects.create(
                warehouse=mad, code=code, supplier=supplier, dock=dock, expected_at=now + timedelta(days=days), asn=code
            )
            for code, days in (("REC-0001", -1), ("REC-0002", 2), ("REC-0003", 1))
        )
        line = ReceptionLine.objects.create(reception=received, product=products["GAL-008"], expected_qty=Decimal("200"))
        ReceptionLine.objects.create(reception=expected, product=products["LEC-001"], expected_qty=Decimal("300"))
        ReceptionLine.objects.create(reception=incident, product=products["ACE-005"], expected_qty=Decimal("80"))
        svc = ReceptionSvc()
        svc.confirm(received, [{
            "line": line, "received_qty": Decimal("200"), "lot_code": "LREC-0001",
            "expires_at": timezone.localdate() + timedelta(days=240), "putaway_location": mad_storage[0],
        }], actor)
        svc.report_incident(incident, "Palé dañado en el transporte", actor)
        # Pedidos: tres pendientes y uno lanzado a picking, que reserva stock de verdad.
        orders = []
        for n, (customer, sku, qty) in enumerate([
            ("Supermercados Sol", "LEC-001", 60), ("Mercado Central", "ARR-003", 90),
            ("Tienda Gourmet", "ACE-005", 24), ("Colegio San Luis", "AGU-006", 150),
        ], start=1):
            order = Order.objects.create(
                warehouse=mad, code=f"PED-{n:04}", cutoff_at=now + timedelta(hours=n * 3 - 6),
                destination_address=f"Calle Mayor {n}, Madrid", customer=customer, carrier="SEUR",
            )
            OrderLine.objects.create(
                order=order, product=products[sku], quantity=Decimal(qty),
                weight_kg=Decimal(qty) * products[sku].unit_weight_kg,
            )
            orders.append(order)
        OrderService().launch_picking_wave(mad, [orders[0].uuid], actor)
        # Traspaso confirmado: reserva en Madrid lo que luego recogerá el transportista.
        transfer = Transfer.objects.create(
            organization=org, code="TRP-0001", source_warehouse=mad, target_warehouse=bcn,
            pickup_at=now + timedelta(days=1), expected_arrival_at=now + timedelta(days=2), carrier="Transportes Levante",
            created_by=actor,
        )
        TransferLine.objects.create(
            transfer=transfer, product=products["PAS-004"], quantity=Decimal("100"),
            target_location=Location.objects.get(warehouse=bcn, code="BCN-02-A01-1"),
        )
        TransferSvc().confirm(transfer, actor)
        # Recuento abierto del pasillo A01 de Madrid.
        CountSvc().start(warehouse=mad, code="REC-CIC-0001", actor=actor, aisle="A01")
        for name, report, frequency in (
            ("Inventario semanal", Report.INVENTORY, Frequency.WEEKLY), ("Caducidades mensual", Report.LOTS, Frequency.MONTHLY),
        ):
            ScheduledExport.objects.create(organization=org, name=name, report=report, frequency=frequency)
