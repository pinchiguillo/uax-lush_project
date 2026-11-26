"""El relleno de organization sobre datos que ya existían antes de las organizaciones."""
from datetime import datetime, timezone

from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from common.testing import CommittingTestCase

BEFORE = [
    ("warehouses", "0001_initial"),
    ("catalog", "0001_initial"),
    ("orders", "0001_initial"),
    ("integrations", "0001_initial"),
    ("audit", "0001_initial"),
    ("accounts", "0002_cognitoidentity"),
]


class DefaultOrganizationBackfillTests(CommittingTestCase):
    def tearDown(self):
        # Deja la base en la última migración para los tests siguientes.
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        super().tearDown()

    def test_existing_rows_are_assigned_to_one_default_organization(self):
        executor = MigrationExecutor(connection)
        executor.migrate(BEFORE)
        old = executor.loader.project_state(BEFORE).apps
        warehouse = old.get_model("warehouses", "Warehouse").objects.create(code="W1", name="W")
        zone = old.get_model("warehouses", "Zone").objects.create(warehouse=warehouse, zone_type="STORAGE", name="S")
        old.get_model("warehouses", "Location").objects.create(
            zone=zone, code="L1", max_weight_kg=1, volume_m3=1
        )
        old.get_model("catalog", "Category").objects.create(name="C")
        old.get_model("catalog", "Supplier").objects.create(name="S")
        old.get_model("catalog", "Product").objects.create(sku="P1", name="P")
        old.get_model("orders", "Order").objects.create(
            warehouse=warehouse, code="O1", cutoff_at=datetime.now(timezone.utc), destination_address="x"
        )
        old.get_model("integrations", "ChannelConnection").objects.create(
            kind="ESHOP", platform="shopify", secret_ref="X"
        )

        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        new = executor.loader.project_state(executor.loader.graph.leaf_nodes()).apps

        organizations = new.get_model("organizations", "Organization").objects.all()
        self.assertEqual([o.name for o in organizations], ["Organización por defecto"])
        for app, model in (
            ("warehouses", "Warehouse"), ("warehouses", "Location"), ("catalog", "Category"),
            ("catalog", "Supplier"), ("catalog", "Product"), ("orders", "Order"),
            ("integrations", "ChannelConnection"),
        ):
            with self.subTest(model=model):
                rows = new.get_model(app, model).objects.all()
                self.assertTrue(rows.exists())
                self.assertEqual({r.organization_id for r in rows}, {organizations[0].pk})
