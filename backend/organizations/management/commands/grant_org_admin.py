"""Hace administrador de una organización a un usuario existente (sirve para el primer administrador)."""
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from accounts.models import User
from audit.models import AuditLog

from ...models import Membership, Organization, OrganizationSettings, OrgRole


class Command(BaseCommand):
    help = "Hace administrador de una organización a un usuario."

    def add_arguments(self, parser):
        parser.add_argument("username")
        parser.add_argument("--organization", required=True, help="uuid de la organización")

    def handle(self, *args, username, organization, **options):
        user = User.objects.filter(username=username).first()
        if user is None:
            raise CommandError(f"No existe el usuario «{username}».")
        org = self._organization(organization)
        with transaction.atomic():
            membership, created = Membership.objects.get_or_create(
                user=user, organization=org, defaults={"role": OrgRole.ADMINISTRATOR}
            )
            OrganizationSettings.objects.get_or_create(organization=org)
            # Idempotente: la auditoría solo deja rastro si algo cambió.
            if created or membership.role != OrgRole.ADMINISTRATOR:
                membership.role = OrgRole.ADMINISTRATOR
                membership.save(update_fields=["role"])
                AuditLog.append(
                    action="member.grant_admin", target_ref=str(membership.uuid), actor_id=None,
                    organization_id=org.pk,
                )
        self.stdout.write(f"«{username}» es administrador de «{org.name}».")

    def _organization(self, uuid):
        try:
            org = Organization.objects.filter(uuid=uuid).first()
        except (ValidationError, ValueError):
            org = None
        if org is None:
            raise CommandError(f"No existe la organización {uuid}.")
        return org
