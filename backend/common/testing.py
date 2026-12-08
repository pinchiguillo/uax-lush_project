"""Pequeñas fábricas compartidas por los tests de todas las apps."""
from datetime import date
from decimal import Decimal

from django.db import connection
from django.test import TransactionTestCase

from accounts.models import User
from catalog.models import Lot, Product
from organizations.models import Membership, Organization, WarehouseAccess
from staff.models import OrganizationAccount
from warehouses.models import Location, Warehouse, Zone, ZoneType


def make_organization(name: str = "Org") -> Organization:
    return Organization.objects.get_or_create(name=name)[0]


def make_user(username: str = "ana") -> User:
    return User.objects.create(username=username)


def set_plan(organization: Organization, plan: str) -> None:
    """Cambia el plan de la cuenta de la organización (los límites salen de él)."""
    OrganizationAccount.objects.filter(organization=organization).update(plan=plan)


def make_member(user: User, organization: Organization, role: str, warehouses: dict | None = None) -> Membership:
    membership = Membership.objects.create(user=user, organization=organization, role=role)
    for warehouse, warehouse_role in (warehouses or {}).items():
        WarehouseAccess.objects.create(membership=membership, warehouse=warehouse, role=warehouse_role)
    return membership


def make_warehouse(code: str = "WH1", organization: Organization | None = None) -> Warehouse:
    warehouse = Warehouse.objects.create(
        code=code, name=f"Warehouse {code}", organization=organization or make_organization()
    )
    Zone.objects.create(warehouse=warehouse, zone_type=ZoneType.STORAGE, name="Storage")
    return warehouse


def make_location(warehouse: Warehouse, code: str) -> Location:
    zone = warehouse.zones.first()
    return Location.objects.create(
        zone=zone, code=code, max_weight_kg=Decimal("1000"), volume_m3=Decimal("2.000")
    )


def make_product(sku: str = "SKU-1", organization: Organization | None = None, **extra) -> Product:
    return Product.objects.create(
        sku=sku, name=f"Product {sku}", organization=organization or make_organization(), **extra
    )


def make_lot(product: Product, code: str, expires: date | None = None) -> Lot:
    return Lot.objects.create(product=product, lot_code=code, expires_at=expires)


def audit_writes(queries) -> tuple[int, int]:
    """(UPDATE de AuditHead, INSERT en AuditLog) entre unas consultas capturadas con CaptureQueriesContext.

    Cada UPDATE de la cabeza es una vuelta por el bloqueo global de la cadena de auditoría.
    """
    sql = [query["sql"] for query in queries]
    return (sum(s.startswith('UPDATE "audit_audithead"') for s in sql),
            sum(s.startswith('INSERT INTO "audit_auditlog"') for s in sql))


class CommittingTestCase(TransactionTestCase):
    """Para tests que necesitan commits reales, como los que usan hilos.

    Después Django vacía las tablas con TRUNCATE, que las tablas de historial rechazan.
    Esta clase base lo permite en la sesión solo mientras limpia.
    """

    def _fixture_teardown(self):
        postgres = connection.vendor == "postgresql"
        if postgres:
            connection.cursor().execute("SET lush.allow_truncate = 'on'")
        try:
            super()._fixture_teardown()
        finally:
            if postgres:
                connection.cursor().execute("RESET lush.allow_truncate")


def run_race(*actions, timeout: int = 30) -> list:
    """Lanza las acciones en hilos que arrancan a la vez y devuelve, en orden, su resultado o su excepción.

    Falla si algún hilo sigue vivo pasado el timeout (interbloqueo). Cada hilo cierra su conexión.
    """
    import threading

    barrier, results = threading.Barrier(len(actions)), [None] * len(actions)

    def run(index, action):
        try:
            barrier.wait(5)
            results[index] = action()
        except Exception as error:  # noqa: BLE001 (el test comprueba el tipo)
            results[index] = error
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(i, a)) for i, a in enumerate(actions)]
    [t.start() for t in threads]
    [t.join(timeout) for t in threads]
    # Un interbloqueo que detecta Postgres llega como excepción en `results`; esto es para el que no detecta.
    assert not any(t.is_alive() for t in threads), f"Un hilo sigue esperando pasados {timeout} s"
    return results
