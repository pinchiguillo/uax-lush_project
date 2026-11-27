from datetime import timedelta

from django.db.models.signals import post_save
from django.dispatch import receiver
from django.utils import timezone

from organizations.models import Organization

from .models import OrganizationAccount
from .plans import TRIAL_DAYS


@receiver(post_save, sender=Organization)
def open_account(sender, instance, created, raw=False, **kwargs):
    # Toda organización, nazca en la app o en el backoffice, empieza en prueba con el plan básico.
    if created and not raw:
        OrganizationAccount.objects.get_or_create(organization=instance, defaults={
            "code": OrganizationAccount.next_code(),
            "trial_ends_on": timezone.localdate() + timedelta(days=TRIAL_DAYS),
        })
