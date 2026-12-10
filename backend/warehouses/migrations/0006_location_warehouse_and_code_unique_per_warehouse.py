import django.db.models.deletion
from django.db import migrations, models
from django.db.models import OuterRef, Subquery


def copy_warehouse_from_zone(apps, schema_editor):
    # Una sola UPDATE: el almacén de cada ubicación es el de su zona.
    Location = apps.get_model("warehouses", "Location")
    Zone = apps.get_model("warehouses", "Zone")
    Location.objects.update(warehouse=Subquery(Zone.objects.filter(pk=OuterRef("zone")).values("warehouse")[:1]))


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
        migrations.AlterField(
            model_name="location",
            name="warehouse",
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE, related_name="+", to="warehouses.warehouse"
            ),
        ),
        # Los códigos ya eran únicos en la organización, así que también lo son en cada almacén.
        migrations.RemoveConstraint(model_name="location", name="location_code_unique_per_org"),
        migrations.AddConstraint(
            model_name="location",
            constraint=models.UniqueConstraint(
                fields=("warehouse", "code"), name="location_code_unique_per_warehouse",
                violation_error_message="Ya existe una ubicación con este código en el almacén.",
            ),
        ),
    ]
