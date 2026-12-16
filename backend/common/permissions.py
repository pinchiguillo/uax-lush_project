"""Permisos de la API: pertenencia a la organización de la cabecera y roles mínimos."""
from uuid import UUID

from django.core.exceptions import ImproperlyConfigured
from django.db.models import Prefetch
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import SAFE_METHODS, BasePermission

from organizations.models import ROLE_LEVEL, Membership, WarehouseAccess

from .tenancy import Access

HEADER = "X-Organization"


# El 403 de DRF dice «Usted no tiene permiso…»: el de la API habla como los frontends.
ROLE_DENIED = "No tienes permiso para hacer esto con tu rol."


class OrganizationMember(BasePermission):
    """Resuelve `X-Organization` y deja `request.access`.

    Falta, malformada o ajena dan el mismo 404, para no revelar qué organizaciones existen.
    Va detrás de IsAuthenticated: sin sesión se contesta 401 y no 404.
    """

    def has_permission(self, request, view):
        if getattr(request, "access", None) is not None:
            return True
        user = request.user
        if not user or not user.is_authenticated:
            return False
        try:
            org_uuid = UUID(request.headers.get(HEADER, ""))
        except ValueError:
            raise NotFound() from None
        membership = (
            Membership.objects.select_related("organization")
            .prefetch_related(Prefetch(
                "warehouse_access",
                # Una fila de otra organización nunca debe conceder nada.
                queryset=WarehouseAccess.objects.filter(warehouse__organization__uuid=org_uuid),
            ))
            .filter(user=user, organization__uuid=org_uuid)
            .first()
        )
        if membership is None:
            raise NotFound()
        request.access = Access(
            organization=membership.organization,
            membership=membership,
            role=membership.role,
            warehouse_roles={a.warehouse_id: a.role for a in membership.warehouse_access.all()},
        )
        return True


def require_role(request, role: str, warehouse=None) -> None:
    """403 si el nivel efectivo (de la organización o del almacén) queda por debajo de `role`."""
    warehouse_id = getattr(warehouse, "pk", warehouse)
    if request.access.level(warehouse_id) < ROLE_LEVEL[role]:
        raise PermissionDenied(ROLE_DENIED)


# Roles del staff de Estiba: grupos de Django, que da `manage.py grant_staff`.
STAFF_ROLES = ("staff:support", "staff:billing", "staff:admin")


def staff_roles(user) -> set[str]:
    """Roles de staff del usuario; una consulta por petición."""
    if not user or not user.is_authenticated:
        return set()
    if not hasattr(user, "_staff_roles"):
        user._staff_roles = set(user.groups.filter(name__in=STAFF_ROLES).values_list("name", flat=True))
    return user._staff_roles


class IsStaff(BasePermission):
    """Cualquier staff, solo lectura. Cada escritura declara su rol con HasStaffRole: cerrado por defecto."""

    message = ROLE_DENIED

    def has_permission(self, request, view):
        return request.method in SAFE_METHODS and bool(staff_roles(request.user))


def HasStaffRole(*roles: str) -> type[BasePermission]:  # noqa: N802 (se usa como una clase)
    """Permiso que exige alguno de `roles`; staff:admin pasa siempre."""
    allowed = {*roles, "staff:admin"}
    unknown = allowed - set(STAFF_ROLES)
    # No un assert: con `python -O` desaparece y un rol mal escrito dejaría la vista solo para staff:admin.
    if unknown:
        raise ImproperlyConfigured(f"Unknown staff roles: {unknown}")

    class _HasStaffRole(BasePermission):
        message = ROLE_DENIED

        def has_permission(self, request, view):
            return bool(staff_roles(request.user) & allowed)

    _HasStaffRole.__name__ = f"HasStaffRole({', '.join(sorted(allowed))})"
    return _HasStaffRole
