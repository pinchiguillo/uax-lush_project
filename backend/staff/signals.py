from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.utils import timezone

from organizations.models import Organization

from .models import OrganizationAccount
from .plans import TRIAL_DAYS


@receiver(post_save, sender=Organization)
def on_organization_created(sender, instance, created, raw=False, **kwargs):
    if created and not raw:
        open_account(instance)


def open_account(organization):
    # Toda organización, nazca en la app o en el backoffice, empieza en prueba con el plan básico.
    for attempt in range(5):
        try:
            # Punto de guardado propio: un código repetido por otra alta a la vez no tumba el alta.
            with transaction.atomic():
                OrganizationAccount.objects.create(
                    organization=organization, code=OrganizationAccount.next_code(),
                    trial_ends_on=timezone.localdate() + timedelta(days=TRIAL_DAYS),
                )
            return
        except IntegrityError:
            if OrganizationAccount.objects.filter(organization=organization).exists():
                return  # otra petición le abrió la cuenta a la vez
            if attempt == 4:
                raise


def open_missing_accounts():
    """Abre la cuenta de las organizaciones que no la tienen.

    En un despliegue rolling, las tareas antiguas (sin esta señal) pueden crear organizaciones
    después de que staff/0003 haya corrido; el backoffice las recoge al listar.
    """
    for organization in Organization.objects.filter(account__isnull=True):
        open_account(organization)
