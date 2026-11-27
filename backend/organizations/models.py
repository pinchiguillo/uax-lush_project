"""Organizaciones (clientes), sus miembros y los permisos por almacén."""
from datetime import time
from uuid import uuid4

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


class OrgRole(models.TextChoices):
    ADMINISTRATOR = "ADMINISTRATOR"
    MANAGER = "MANAGER"
    OPERATOR = "OPERATOR"
    VIEWER = "VIEWER"


class WarehouseRole(models.TextChoices):
    NONE = "NONE"
    VIEWER = "VIEWER"
    OPERATOR = "OPERATOR"
    MANAGER = "MANAGER"


# Orden de permisos, de menos a más. Sirve para ambos enums porque comparten nombres y orden.
ROLE_LEVEL: dict[str, int] = {"NONE": 0, "VIEWER": 1, "OPERATOR": 2, "MANAGER": 3, "ADMINISTRATOR": 4}


class Organization(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    name = models.CharField(max_length=120)
    # upload_to no se usa: el almacenamiento lo decide la capa de ficheros.
    logo = models.ImageField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    def __str__(self) -> str:
        return self.name


class Membership(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="memberships")
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="memberships")
    role = models.CharField(max_length=15, choices=OrgRole)
    job_title = models.CharField(max_length=80, blank=True)
    last_access_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "organization"], name="membership_unique_per_user_and_org",
                violation_error_message="The user is already a member of the organization."),
        ]


class WarehouseAccess(models.Model):
    membership = models.ForeignKey(Membership, on_delete=models.CASCADE, related_name="warehouse_access")
    warehouse = models.ForeignKey("warehouses.Warehouse", on_delete=models.CASCADE, related_name="+")
    role = models.CharField(max_length=10, choices=WarehouseRole)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["membership", "warehouse"], name="access_unique_per_membership_warehouse",
                violation_error_message="The member already has access to this warehouse."),
        ]


class InvitationStatus(models.TextChoices):
    PENDING = "PENDING"
    ACCEPTED = "ACCEPTED"
    REJECTED = "REJECTED"
    REVOKED = "REVOKED"


class Invitation(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="invitations")
    email = models.EmailField()
    role = models.CharField(max_length=15, choices=OrgRole)
    # Lista de {"warehouse": uuid, "role": WarehouseRole}.
    grants = models.JSONField(default=list, blank=True)
    invited_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    expires_at = models.DateTimeField()
    status = models.CharField(max_length=10, choices=InvitationStatus, default=InvitationStatus.PENDING)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            # Una sola invitación viva por correo y organización.
            models.UniqueConstraint(
                fields=["organization", "email"],
                condition=Q(status="PENDING"),
                name="invitation_one_pending_per_org_email",
                violation_error_message="There is already a pending invitation for this email.",
            ),
        ]


class PickingPolicy(models.TextChoices):
    FEFO = "FEFO"
    FIFO = "FIFO"


class OrganizationSettings(models.Model):
    organization = models.OneToOneField(Organization, on_delete=models.CASCADE, related_name="settings")
    trade_name = models.CharField(max_length=120, blank=True)
    legal_name = models.CharField(max_length=160, blank=True)
    tax_id = models.CharField(max_length=30, blank=True)
    fiscal_address = models.CharField(max_length=200, blank=True)
    address_line2 = models.CharField(max_length=160, blank=True)
    postal_code = models.CharField(max_length=12, blank=True)
    city = models.CharField(max_length=80, blank=True)
    province = models.CharField(max_length=80, blank=True)
    billing_email = models.EmailField(blank=True)
    privacy_email = models.EmailField(blank=True)
    billing_contact_name = models.CharField(max_length=120, blank=True)
    country_code = models.CharField(max_length=2, default="ES")
    cutoff_time = models.TimeField(default=time(13, 0))
    picking_policy = models.CharField(max_length=4, choices=PickingPolicy, default=PickingPolicy.FEFO)
    version = models.PositiveIntegerField(default=1)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["tax_id"], condition=~Q(tax_id=""), name="settings_tax_id_unique",
                violation_error_message="An organization with this tax ID already exists.",
            ),
        ]


class LegalChangeKind(models.TextChoices):
    IDENTITY = "IDENTITY"
    PRIVACY = "PRIVACY"


class LegalChangeStatus(models.TextChoices):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


class LegalChangeRequest(models.Model):
    """Cambio de datos legales que resuelve el staff (#58)."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="legal_change_requests")
    kind = models.CharField(max_length=10, choices=LegalChangeKind)
    reason = models.TextField()
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    status = models.CharField(max_length=10, choices=LegalChangeStatus, default=LegalChangeStatus.PENDING)
    created_at = models.DateTimeField(default=timezone.now)
    # Los rellena el staff (#58) al aprobar o rechazar.
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_reason = models.TextField(blank=True)
    # Lo que se pide cambiar: {legal_name, tax_id} en IDENTITY y {} en PRIVACY.
    proposed = models.JSONField(default=dict, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["organization", "kind"],
                condition=Q(status="PENDING"),
                name="legalchange_one_pending_per_org_kind",
                violation_error_message="There is already a pending request of this kind.",
            ),
        ]
