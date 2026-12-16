import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("warehouses", "0006_location_warehouse"),
    ]

    operations = [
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
