"""Relleno de organization en las migraciones que añaden esa FK a tablas con datos."""
from django.db import migrations


def backfill_default_organization(*models: str):
    """RunPython que asigna a las filas sin organización una "Organización por defecto".

    Cada modelo va como "app.Model". La organización solo se crea si alguna tabla tiene filas.
    """

    def forwards(apps, schema_editor):
        default = None
        for label in models:
            rows = apps.get_model(label).objects.filter(organization__isnull=True)
            if not rows.exists():
                continue
            if default is None:
                default = apps.get_model("organizations", "Organization").objects.get_or_create(
                    name="Organización por defecto"
                )[0]
            rows.update(organization=default)

    return migrations.RunPython(forwards, migrations.RunPython.noop)
