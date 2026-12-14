import django.db.models.deletion
from django.db import migrations, models
from django.db.models import OuterRef, Subquery


def copy_warehouse_from_zone(apps, schema_editor):
    # Una sola UPDATE: el almacén de cada ubicación es el de su zona.
    Location = apps.get_model("warehouses", "Location")
    Zone = apps.get_model("warehouses", "Zone")
    Location.objects.update(warehouse=Subquery(Zone.objects.filter(pk=OuterRef("zone")).values("warehouse")[:1]))


# El NOT NULL y el UNIQUE van en 0007, en otra transacción: así ningún ALTER TABLE coincide con
# eventos de la FK que el UPDATE pudiera dejar pendientes.
class Migration(migrations.Migration):

    dependencies = [
        ("warehouses", "0005_alter_dock_dock_code_unique_per_warehouse_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="location",
            name="warehouse",
            field=models.ForeignKey(
                null=True, on_delete=django.db.models.deletion.CASCADE, related_name="+", to="warehouses.warehouse"
            ),
        ),
        migrations.RunPython(copy_warehouse_from_zone, migrations.RunPython.noop),
    ]
