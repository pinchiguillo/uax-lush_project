from uuid import uuid4

from django.conf import settings
from django.db import models
from django.utils import timezone

from .plans import Plan


class Theme(models.TextChoices):
    LIGHT = "light"
    DARK = "dark"
    SYSTEM = "system"


class StaffPreferences(models.Model):
    """Preferencias de cada persona del staff: las sigue a cualquier navegador."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.CASCADE, related_name="staff_preferences"
    )
    theme = models.CharField(max_length=10, choices=Theme, default=Theme.LIGHT)
    search_organizations = models.BooleanField(default=True)
    search_people = models.BooleanField(default=True)
    search_invoices = models.BooleanField(default=True)


class OrganizationStatus(models.TextChoices):
    TRIAL = "TRIAL"
    ACTIVE = "ACTIVE"
    PAYMENT_FAILED = "PAYMENT_FAILED"
    SUSPENDED = "SUSPENDED"
    CLOSED = "CLOSED"


class OrganizationAccount(models.Model):
    """Lo comercial de una organización: plan, estado y gestor. Los datos fiscales están en
    organizations.OrganizationSettings (#59), que también edita la app."""

    organization = models.OneToOneField(
        "organizations.Organization", primary_key=True, on_delete=models.CASCADE, related_name="account"
    )
    # Código visible («ORG-0412»): solo se muestra, se busca y se exporta.
    code = models.CharField(max_length=12, unique=True)
    plan = models.CharField(max_length=15, choices=Plan, default=Plan.BASIC)
    status = models.CharField(max_length=15, choices=OrganizationStatus, default=OrganizationStatus.TRIAL)
    trial_ends_on = models.DateField(null=True, blank=True)
    account_manager = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    payment_method = models.CharField(max_length=80, blank=True)
    # Traspaso de gestor pendiente (como mucho uno; el historial está en la auditoría).
    transfer_to = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    transfer_requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    transfer_reason = models.TextField(blank=True)
    transfer_requested_at = models.DateTimeField(null=True, blank=True)

    @classmethod
    def next_code(cls) -> str:
        # shortcut: dos altas a la vez pueden calcular el mismo código (la segunda choca con el
        # UNIQUE: 409) y el orden de texto vale hasta ORG-9999. Pasar a una secuencia de Postgres
        # si las altas crecen.
        last = cls.objects.order_by("-code").values_list("code", flat=True).first()
        return f"ORG-{int(last.removeprefix('ORG-')) + 1 if last else 1:04}"


class OrganizationNote(models.Model):
    """Nota interna del staff sobre una organización. No la ve el cliente."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE, related_name="notes")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    text = models.TextField()
    created_at = models.DateTimeField(default=timezone.now)


class InvoiceStatus(models.TextChoices):
    FAILED = "FAILED"
    RETRYING = "RETRYING"
    PENDING = "PENDING"
    PAID = "PAID"


class Invoice(models.Model):
    """Factura de la plataforma. Las creará la integración de pagos; hoy solo se leen."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    code = models.CharField(max_length=20, unique=True)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT, related_name="invoices")
    issued_on = models.DateField()
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(max_length=10, choices=InvoiceStatus, default=InvoiceStatus.PENDING)
    failure_reason = models.CharField(max_length=200, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    # Próximo reintento automático; vacío si ya no quedan.
    next_attempt_on = models.DateField(null=True, blank=True)
    note = models.CharField(max_length=200, blank=True)


class SupportSession(models.Model):
    """Acceso de solo lectura de un staff a la vista de un cliente, con motivo y caducidad."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    staff = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE, related_name="+")
    # Persona del cliente cuya vista se mira (miembro de la organización).
    person = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    reason = models.TextField()
    minutes = models.PositiveSmallIntegerField()
    started_at = models.DateTimeField(default=timezone.now)
    ends_at = models.DateTimeField()
    ended_at = models.DateTimeField(null=True, blank=True)

    @property
    def is_active(self) -> bool:
        return self.ended_at is None and timezone.now() < self.ends_at
