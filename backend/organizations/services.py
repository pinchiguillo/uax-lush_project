"""Reglas de identidad y acceso: organizaciones, miembros, invitaciones y ajustes.

Cada operación va en una transacción y deja su entrada en la auditoría.
"""
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import APIException

from accounts.models import User
from audit.models import AuditLog
from common.errors import DomainError
from staff.plans import limits
from warehouses.models import Warehouse

from .models import (
    ROLE_LEVEL, Invitation, InvitationStatus, Membership, Organization, OrganizationSettings, OrgRole,
    WarehouseAccess,
)

INVITATION_DAYS = 7
# Organizaciones que puede administrar a la vez cada usuario. Cualquiera puede invitar a cualquier
# correo, así que sin tope un tercero crearía organizaciones sin fin para inundar a una víctima de
# invitaciones.
MAX_ORGANIZATIONS_PER_USER = 10


class VersionConflict(APIException):
    status_code = 409
    default_detail = "Los ajustes han cambiado desde que se cargaron."
    default_code = "conflict"


def audit(action, target, actor, organization, **extra):
    AuditLog.append(
        action=action, target_ref=str(target.uuid), actor_id=actor.pk, organization_id=organization.pk, **extra
    )


def audit_many(action, targets, actor, organization):
    """Como audit, con una entrada por cada par (objeto, almacén) y una sola vuelta por la cabeza de la cadena."""
    AuditLog.append_many([
        {"action": action, "target_ref": str(target.uuid), "actor_id": actor.pk,
         "organization_id": organization.pk, "warehouse_id": warehouse_id}
        for target, warehouse_id in targets
    ])


def _grant_errors(role, grants):
    """Un grant de almacén no puede superar al rol de la organización: el 400 señala ese grant."""
    if grants and role == OrgRole.ADMINISTRATOR:
        raise DomainError("Un administrador ya tiene acceso a todos los almacenes.")
    errors = [
        {"role": ["El rol en un almacén no puede estar por encima del rol en la organización."]}
        if ROLE_LEVEL[g["role"]] > ROLE_LEVEL[role] else {}
        for g in grants
    ]
    if any(errors):
        raise serializers.ValidationError({"grants": errors})


def lock_organization(org_pk) -> Organization:
    """Primer bloqueo de toda operación con límites del plan: las serializa por organización."""
    # no_key: un FOR UPDATE normal choca con el KEY SHARE de cualquier INSERT hijo (p. ej. AuditLog)
    # y provoca un interbloqueo con AuditHead.
    return Organization.objects.select_for_update(no_key=True, of=("self",)).get(pk=org_pk)


def live_invitations(org):
    return Invitation.objects.filter(organization=org, status=InvitationStatus.PENDING, expires_at__gt=timezone.now())


class AccessSvc:
    # Organizaciones

    @transaction.atomic
    def create_organization(self, user: User, name: str) -> Organization:
        # Bloquear al usuario serializa sus altas: dos peticiones a la vez no pasan el tope juntas.
        User.objects.select_for_update().get(pk=user.pk)
        # Se cuentan las organizaciones que existen hoy y que administra: las borradas o abandonadas
        # liberan su hueco. No es un cupo de por vida.
        administered = Membership.objects.filter(user=user, role=OrgRole.ADMINISTRATOR).count()
        if administered >= MAX_ORGANIZATIONS_PER_USER:
            raise DomainError(
                f"Ya administras {administered} organizaciones, el máximo por usuario "
                f"({MAX_ORGANIZATIONS_PER_USER}). Para crear otra, deja de administrar alguna."
            )
        org = Organization.objects.create(name=name)
        Membership.objects.create(user=user, organization=org, role=OrgRole.ADMINISTRATOR)
        OrganizationSettings.objects.create(organization=org)
        audit("organization.create", org, user, org)
        return org

    # Miembros

    def _lock_admins(self, org) -> list[Membership]:
        # Bloquear las filas de los administradores serializa los cambios que podrían dejar la organización sin ninguno.
        return list(Membership.objects.select_for_update().filter(organization=org, role=OrgRole.ADMINISTRATOR).order_by("pk"))

    @transaction.atomic
    def update_member(self, membership, actor, *, role=None, job_title=None) -> Membership:
        admins = self._lock_admins(membership.organization_id)
        membership.refresh_from_db()
        if role is not None:
            if membership.role == OrgRole.ADMINISTRATOR and role != OrgRole.ADMINISTRATOR and len(admins) <= 1:
                raise DomainError("La organización debe conservar al menos un administrador.")
            membership.role = role
        if job_title is not None:
            membership.job_title = job_title
        membership.save()
        audit("member.update", membership, actor, membership.organization)
        return membership

    @transaction.atomic
    def remove_member(self, membership, actor) -> None:
        admins = self._lock_admins(membership.organization_id)
        membership.refresh_from_db()
        if membership.role == OrgRole.ADMINISTRATOR and len(admins) <= 1:
            raise DomainError("La organización debe conservar al menos un administrador.")
        User.objects.filter(pk=membership.user_id, last_organization=membership.organization).update(
            last_organization=None
        )
        membership.delete()
        audit("member.remove", membership, actor, membership.organization)

    @transaction.atomic
    def set_warehouse_role(self, membership, warehouse, role, actor) -> None:
        membership = Membership.objects.select_for_update(of=("self",)).select_related("organization").get(pk=membership.pk)
        if membership.role == OrgRole.ADMINISTRATOR:
            raise DomainError("Un administrador tiene acceso a todos los almacenes.")
        if ROLE_LEVEL[role] > ROLE_LEVEL[membership.role]:
            raise serializers.ValidationError({"role": ["El rol en un almacén no puede estar por encima del rol en la organización."]})
        WarehouseAccess.objects.update_or_create(membership=membership, warehouse=warehouse, defaults={"role": role})
        audit("warehouse_access.set", membership, actor, membership.organization, warehouse_id=warehouse.pk)

    # Invitaciones

    @transaction.atomic
    def create_invitation(self, org, actor, *, email, role, grants=()) -> Invitation:
        grants = list(grants)
        _grant_errors(role, grants)
        org = lock_organization(org.pk)
        if Membership.objects.filter(organization=org, user__email__iexact=email).exists():
            raise DomainError("Esa persona ya es miembro.")
        live = Invitation.objects.select_for_update().filter(
            organization=org, email__iexact=email, status=InvitationStatus.PENDING
        ).first()
        if live is not None:
            if live.expires_at > timezone.now():
                raise DomainError("Ya hay una invitación pendiente para ese correo.")
            # La caducada sigue PENDING y chocaría con la restricción de una viva por correo.
            live.status = InvitationStatus.REVOKED
            live.save(update_fields=["status"])
        # Una invitación viva ya ocupa su plaza: si no, invitar a seis personas y aceptarlas pasaría el límite.
        if Membership.objects.filter(organization=org).count() + live_invitations(org).count() >= limits(org)["max_people"]:
            raise DomainError("Se ha alcanzado el límite de personas del plan.")
        invitation = Invitation.objects.create(
            organization=org, email=email, role=role, grants=grants, invited_by=actor,
            expires_at=timezone.now() + timedelta(days=INVITATION_DAYS),
        )
        audit("invitation.create", invitation, actor, org)
        self._send_email(invitation)
        return invitation

    def _pending(self, invitation) -> Invitation:
        locked = Invitation.objects.select_for_update(of=("self",)).select_related("organization").get(pk=invitation.pk)
        if locked.status != InvitationStatus.PENDING:
            raise DomainError("La invitación no está pendiente.")
        return locked

    def _live(self, invitation, user) -> Invitation:
        locked = self._pending(invitation)
        if locked.expires_at <= timezone.now():
            raise DomainError("La invitación ha caducado.")
        if not user.email or user.email.lower() != locked.email.lower():
            raise DomainError("La invitación es para otro correo.")
        return locked

    @transaction.atomic
    def revoke_invitation(self, invitation, actor) -> Invitation:
        locked = self._pending(invitation)
        locked.status = InvitationStatus.REVOKED
        locked.save(update_fields=["status"])
        audit("invitation.revoke", locked, actor, locked.organization)
        return locked

    @transaction.atomic
    def resend_invitation(self, invitation, actor, reason: str = "") -> Invitation:
        """Alarga la caducidad y vuelve a enviar el correo. También lo usa el staff (#58)."""
        org = lock_organization(invitation.organization_id)
        locked = self._pending(invitation)
        # Reactivar una caducada vuelve a ocupar plaza: se cuenta igual que al crearla.
        if locked.expires_at <= timezone.now() and Membership.objects.filter(organization=org).count() + live_invitations(org).count() >= limits(org)["max_people"]:
            raise DomainError("Se ha alcanzado el límite de personas del plan.")
        locked.expires_at = timezone.now() + timedelta(days=INVITATION_DAYS)
        locked.save(update_fields=["expires_at"])
        audit("invitation.resend", locked, actor, locked.organization, reason=reason)
        self._send_email(locked)
        return locked

    @transaction.atomic
    def accept_invitation(self, invitation, user) -> Membership:
        lock_organization(invitation.organization_id)
        locked = self._live(invitation, user)
        org = locked.organization
        if Membership.objects.filter(user=user, organization=org).exists():
            raise DomainError("Ya eres miembro de esta organización.")
        # La invitación ya ocupaba plaza, pero una bajada de plan solo cuenta miembros: se vuelve a mirar.
        if Membership.objects.filter(organization=org).count() >= limits(org)["max_people"]:
            raise DomainError("Se ha alcanzado el límite de personas del plan.")
        membership = Membership.objects.create(user=user, organization=org, role=locked.role)
        warehouses = dict(Warehouse.objects.filter(organization=org).values_list("uuid", "pk"))
        for grant in locked.grants:
            # Un almacén borrado desde la invitación se ignora.
            pk = next((v for k, v in warehouses.items() if str(k) == grant["warehouse"]), None)
            if pk is not None:
                WarehouseAccess.objects.create(membership=membership, warehouse_id=pk, role=grant["role"])
        locked.status = InvitationStatus.ACCEPTED
        locked.save(update_fields=["status"])
        audit("invitation.accept", locked, user, org)
        return membership

    @transaction.atomic
    def reject_invitation(self, invitation, user) -> Invitation:
        locked = self._live(invitation, user)
        locked.status = InvitationStatus.REJECTED
        locked.save(update_fields=["status"])
        audit("invitation.reject", locked, user, locked.organization)
        return locked

    def _send_email(self, invitation) -> None:
        org_name, role, to = invitation.organization.name, invitation.role, invitation.email
        expires = invitation.expires_at.strftime("%d/%m/%Y")
        body = (
            f"Te han invitado a unirte a {org_name} en Lush con el rol {role}.\n\n"
            f"Entra con este correo para aceptar o rechazar la invitación: {settings.APP_PUBLIC_URL}\n\n"
            f"La invitación caduca el {expires}."
        )
        # Tras el commit: si la transacción se deshace no sale ningún correo. Un fallo del envío no tumba la petición.
        transaction.on_commit(
            lambda: send_mail(f"Invitación a {org_name} en Lush", body, None, [to]), robust=True
        )

    # Ajustes

    @transaction.atomic
    def update_settings(self, org, actor, data) -> OrganizationSettings:
        data = dict(data)
        version = data.pop("version")
        OrganizationSettings.objects.get_or_create(organization=org)
        row = OrganizationSettings.objects.select_for_update().get(organization=org)
        if row.version != version:
            raise VersionConflict()
        for field, value in data.items():
            setattr(row, field, value)
        row.version += 1
        row.save()
        AuditLog.append(
            action="settings.update", target_ref=str(org.uuid), actor_id=actor.pk, organization_id=org.pk
        )
        return row
