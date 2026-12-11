"""Datos sintéticos para medir las listas de products y locations (#63). Nunca en producción.

Uso, dentro del contenedor de la API, contra una base de datos desechable:
    BENCH_PRODUCTS=50000 BENCH_LOCATIONS=20000 python manage.py shell < bench/seed.py
Imprime ORG, ADMIN y OPERATOR (cookies de sesión) para la herramienta de carga.
"""
import os
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import Client

from catalog.models import Product
from organizations.models import Membership, Organization, OrgRole, WarehouseAccess, WarehouseRole
from warehouses.models import Location, Warehouse, Zone, ZoneType

PRODUCTS = int(os.environ.get("BENCH_PRODUCTS", "50000"))
LOCATIONS = int(os.environ.get("BENCH_LOCATIONS", "20000"))
BATCH = 5000


def organization(name, products, locations):
    org = Organization.objects.create(name=name)
    # bulk_create no pasa por save(): la organización y el almacén se ponen a mano, como haría Location.save().
    Product.objects.bulk_create(
        (Product(organization=org, sku=f"SKU-{n:07}", name=f"Producto {n}") for n in range(products)),
        batch_size=BATCH)
    warehouses = [Warehouse.objects.create(organization=org, code=f"W{w}", name=f"Almacén {w}") for w in range(4)]
    zones = [Zone.objects.create(warehouse=w, zone_type=ZoneType.STORAGE, name=f"Z{z}")
             for w in warehouses for z in range(5)]
    Location.objects.bulk_create(
        (Location(zone=zones[n % len(zones)], warehouse=zones[n % len(zones)].warehouse, organization=org, code=f"L-{n:07}",
                  max_weight_kg=Decimal("1000"), volume_m3=Decimal("2.000")) for n in range(locations)),
        batch_size=BATCH)
    return org, warehouses


def session_for(username, org, role, warehouses=()):
    user = get_user_model().objects.create(username=username)
    membership = Membership.objects.create(user=user, organization=org, role=role)
    for warehouse in warehouses:
        WarehouseAccess.objects.create(membership=membership, warehouse=warehouse, role=WarehouseRole.VIEWER)
    client = Client()
    client.force_login(user)
    return client.cookies["sessionid"].value


org, warehouses = organization("Bench A", PRODUCTS, LOCATIONS)
for noise in ("Bench B", "Bench C"):  # ruido: otras organizaciones en las mismas tablas
    organization(noise, PRODUCTS, LOCATIONS // 4)
admin = session_for("bench-admin", org, OrgRole.ADMINISTRATOR)
operator = session_for("bench-operator", org, OrgRole.VIEWER, warehouses[:2])

assert Product.objects.filter(organization=org).count() == PRODUCTS
assert Location.objects.filter(organization=org).count() == LOCATIONS
if connection.vendor == "postgresql":
    with connection.cursor() as cursor:  # el estado estable que deja autovacuum (index-only scans)
        cursor.execute("VACUUM ANALYZE catalog_product")
        cursor.execute("VACUUM ANALYZE warehouses_location")
print(f"ORG={org.uuid}\nADMIN={admin}\nOPERATOR={operator}")
