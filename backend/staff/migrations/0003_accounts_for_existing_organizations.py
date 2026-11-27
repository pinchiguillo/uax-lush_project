from django.db import migrations


def open_accounts(apps, schema_editor):
    # Las organizaciones que ya existían (las de la app) son clientes activos: sin periodo de prueba.
    Organization = apps.get_model("organizations", "Organization")
    OrganizationAccount = apps.get_model("staff", "OrganizationAccount")
    pending = Organization.objects.filter(account__isnull=True).order_by("created_at", "pk")
    codes = OrganizationAccount.objects.values_list("code", flat=True)
    start = max((int(code.removeprefix("ORG-")) for code in codes), default=0)
    OrganizationAccount.objects.bulk_create([
        OrganizationAccount(organization=org, code=f"ORG-{start + n:04}", status="ACTIVE")
        for n, org in enumerate(pending, start=1)
    ])


class Migration(migrations.Migration):
    dependencies = [
        ("staff", "0002_organization_account_notes_invoices_support"),
    ]

    operations = [migrations.RunPython(open_accounts, migrations.RunPython.noop)]
