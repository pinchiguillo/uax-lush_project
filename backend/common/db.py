"""Utilidades para las migraciones."""
from django.db import migrations

_FORBID_CHANGE = """
CREATE OR REPLACE FUNCTION lush_forbid_change() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'table % is append only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
"""

# TRUNCATE no dispara los triggers de fila, así que tiene el suyo. El ajuste de sesión es la
# salida para los tests, cuya clase base lo activa solo mientras Django vacía las tablas.
_FORBID_TRUNCATE = """
CREATE OR REPLACE FUNCTION lush_forbid_truncate() RETURNS trigger AS $$
BEGIN
    IF current_setting('lush.allow_truncate', true) = 'on' THEN
        RETURN NULL;
    END IF;
    RAISE EXCEPTION 'table % is append only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
"""


def append_only(table: str) -> migrations.RunPython:
    """Operación de migración que prohíbe UPDATE, DELETE y TRUNCATE sobre ``table``.

    Solo PostgreSQL recibe los triggers. SQLite, que se usa para correr rápido en local,
    se apoya en las comprobaciones del código de los modelos.
    """

    def forwards(apps, schema_editor):
        if schema_editor.connection.vendor != "postgresql":
            return
        schema_editor.execute(_FORBID_CHANGE, params=None)  # el % de RAISE no es un parámetro
        schema_editor.execute(_FORBID_TRUNCATE, params=None)
        schema_editor.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION lush_forbid_change()"
        )
        schema_editor.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
            "FOR EACH STATEMENT EXECUTE FUNCTION lush_forbid_truncate()"
        )

    def backwards(apps, schema_editor):
        if schema_editor.connection.vendor != "postgresql":
            return
        schema_editor.execute(f"DROP TRIGGER IF EXISTS {table}_append_only ON {table}")
        schema_editor.execute(f"DROP TRIGGER IF EXISTS {table}_no_truncate ON {table}")

    return migrations.RunPython(forwards, backwards)
