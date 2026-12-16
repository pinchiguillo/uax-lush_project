"""Da o quita un rol de staff. No hay admin de Django: es la única forma de crear staff."""
from django.contrib.auth.models import Group
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q

from accounts.models import User
from audit.models import AuditLog
from common.permissions import STAFF_ROLES


class Command(BaseCommand):
    help = "Da (o con --revoke quita) un rol de staff del backoffice a un usuario."

    def add_arguments(self, parser):
        parser.add_argument("user", help="email verificado o username del usuario (ya enlazado con Cognito)")
        parser.add_argument("role", choices=[role.removeprefix("staff:") for role in STAFF_ROLES])
        parser.add_argument("--revoke", action="store_true", help="quita el rol en vez de darlo")

    @transaction.atomic
    def handle(self, *args, user, role, revoke, **options):
        # Con '@' solo por email (verificado al sincronizar): el username de Cognito lo puede
        # elegir quien se registra y podría ser el correo de otra persona.
        lookup = Q(email__iexact=user) if "@" in user else Q(username=user)
        matches = list(User.objects.filter(lookup)[:2])
        if len(matches) != 1:
            raise CommandError(f"Se esperaba un usuario para {user!r} y hay {len(matches) or 'ninguno'}.")
        target = matches[0]
        group, _ = Group.objects.get_or_create(name=f"staff:{role}")
        has_role = target.groups.filter(pk=group.pk).exists()
        if has_role != revoke:
            # Ya estaba como se pide: no hay nada que cambiar ni que auditar.
            self.stdout.write(f"{target.username} already {'lacks' if revoke else 'has'} {group.name}.")
            return
        (target.groups.remove if revoke else target.groups.add)(group)
        AuditLog.append(action="staff.revoked" if revoke else "staff.granted", target_ref=f"{target.username}:{group.name}")
        self.stdout.write(self.style.SUCCESS(f"{'Revoked' if revoke else 'Granted'} {group.name} for {target.username}."))
