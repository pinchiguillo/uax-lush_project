"""Pequeñas fábricas compartidas por los tests de todas las apps."""
from datetime import date
from decimal import Decimal

from django.db import connection
from django.test import TransactionTestCase

from accounts.models import User
from catalog.models import Lot, Product
from warehouses.models import Location, Warehouse, Zone, ZoneType


def make_user(username: str = "ana") -> User:
    return User.objects.create(username=username)


def make_warehouse(code: str = "WH1") -> Warehouse:
    warehouse = Warehouse.objects.create(code=code, name=f"Warehouse {code}")
    Zone.objects.create(warehouse=warehouse, zone_type=ZoneType.STORAGE, name="Storage")
    return warehouse


def make_location(warehouse: Warehouse, code: str) -> Location:
    zone = warehouse.zones.first()
    return Location.objects.create(
        zone=zone, code=code, max_weight_kg=Decimal("1000"), volume_m3=Decimal("2.000")
    )


def make_product(sku: str = "SKU-1", **extra) -> Product:
    return Product.objects.create(sku=sku, name=f"Product {sku}", **extra)


def make_lot(product: Product, code: str, expires: date | None = None) -> Lot:
    return Lot.objects.create(product=product, lot_code=code, expires_at=expires)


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
