"""Aislamiento por organización y almacén: qué filas ve y con qué nivel actúa cada petición."""
from collections.abc import Callable
from dataclasses import dataclass, field

from django.core.exceptions import FieldDoesNotExist, ImproperlyConfigured
from django.db.models import Model, Q, QuerySet

from alerts.models import Alert
from audit.models import AuditLog
from catalog.models import Category, Lot, Product, Supplier
from integrations.models import ChannelConnection
from inventory.models import CountLine, CycleCount, LotAssignment, StockAdjustment, StockItem, StockMovement, StockPolicy
from orders.models import Order, OrderLine
from organizations.models import (
    ROLE_LEVEL, Invitation, LegalChangeRequest, Membership, Organization, OrganizationSettings, OrgRole,
    WarehouseAccess,
)
from receiving.models import Reception, ReceptionLine
from reports.models import ScheduledExport
from transfers.models import Transfer
from warehouses.models import Dock, Location, Warehouse, Zone


@dataclass(frozen=True)
class Scope:
    """Cómo llegar desde un modelo a su organización y, si lo tiene, a su almacén."""

    org: str
    warehouse: str | None = None
    # Sustituye al filtro por almacén (p. ej. traspasos: almacén origen O destino).
    # La organización se filtra siempre.
    filter: Callable[[QuerySet, "Access"], QuerySet] | None = None


def _either_warehouse(qs: QuerySet, access: "Access") -> QuerySet:
    """Un traspaso lo ve quien puede ver su almacén de origen o el de destino."""
    ids = access.visible_warehouse_ids()
    return qs.filter(Q(source_warehouse__in=ids) | Q(target_warehouse__in=ids))


# Todo modelo que sale por la API (o cuelga de uno que sale) debe estar aquí.
SCOPES: dict[type[Model], Scope] = {
    Warehouse: Scope("organization", "pk"),
    Zone: Scope("warehouse__organization", "warehouse"),
    Location: Scope("organization", "zone__warehouse"),
    Category: Scope("organization"),
    Supplier: Scope("organization"),
    Product: Scope("organization"),
    Lot: Scope("product__organization"),
    StockItem: Scope("location__organization", "location__zone__warehouse"),
    StockAdjustment: Scope("stock_item__location__organization", "stock_item__location__zone__warehouse"),
    LotAssignment: Scope("stock_item__location__organization", "stock_item__location__zone__warehouse"),
    StockPolicy: Scope("warehouse__organization", "warehouse"),
    StockMovement: Scope("warehouse__organization", "warehouse"),
    CycleCount: Scope("warehouse__organization", "warehouse"),
    CountLine: Scope("count__warehouse__organization", "count__warehouse"),
    Order: Scope("organization", "warehouse"),
    OrderLine: Scope("order__organization", "order__warehouse"),
    Dock: Scope("warehouse__organization", "warehouse"),
    Reception: Scope("warehouse__organization", "warehouse"),
    ReceptionLine: Scope("reception__warehouse__organization", "reception__warehouse"),
    Transfer: Scope("organization", "source_warehouse", filter=_either_warehouse),
    Alert: Scope("warehouse__organization", "warehouse"),
    ChannelConnection: Scope("organization"),
    AuditLog: Scope("organization", "warehouse"),
    Membership: Scope("organization"),
    WarehouseAccess: Scope("membership__organization", "warehouse"),
    Invitation: Scope("organization"),
    LegalChangeRequest: Scope("organization"),
    OrganizationSettings: Scope("organization"),
    ScheduledExport: Scope("organization"),
}


@dataclass
class Access:
    organization: Organization
    membership: Membership
    role: str
    warehouse_roles: dict[int, str] = field(default_factory=dict)

    @property
    def is_admin(self) -> bool:
        return self.role == OrgRole.ADMINISTRATOR

    def level(self, warehouse_id: int | None = None) -> int:
        org_level = ROLE_LEVEL[self.role]
        if warehouse_id is None or self.is_admin:
            return org_level
        # El rol del almacén nunca supera al de la organización.
        return min(ROLE_LEVEL[self.warehouse_roles.get(warehouse_id, "NONE")], org_level)

    def visible_warehouse_ids(self) -> set[int]:
        if self.is_admin:
            return set(Warehouse.objects.filter(organization=self.organization).values_list("pk", flat=True))
        return {pk for pk in self.warehouse_roles if self.level(pk) >= ROLE_LEVEL["VIEWER"]}


def _nullable(model: type[Model], path: str) -> bool:
    """Si algún salto del camino admite NULL, hay filas sin almacén."""
    for part in path.split("__"):
        if part == "pk":
            return False
        try:
            field_ = model._meta.get_field(part)
        except FieldDoesNotExist:
            return False
        if field_.null:
            return True
        model = field_.related_model
    return False


def scope_of(model: type[Model]) -> Scope:
    try:
        return SCOPES[model]
    except KeyError:
        raise ImproperlyConfigured(f"{model.__name__} has no entry in tenancy.SCOPES") from None


def scoped(qs: QuerySet, access: Access) -> QuerySet:
    """Deja solo las filas de la organización y, si el modelo tiene almacén, de los que se pueden ver."""
    scope = scope_of(qs.model)
    qs = qs.filter(**{scope.org: access.organization})
    if scope.filter is not None:
        return scope.filter(qs, access)
    if scope.warehouse is None or access.is_admin:
        return qs
    condition = Q(**{f"{scope.warehouse}__in": access.visible_warehouse_ids()})
    if _nullable(qs.model, scope.warehouse):
        # Las filas sin almacén (p. ej. auditoría de la organización) las ve cualquier miembro.
        condition |= Q(**{f"{scope.warehouse}__isnull": True})
    return qs.filter(condition)
