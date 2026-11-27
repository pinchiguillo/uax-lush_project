"""Capa HTTP de los informes: exportaciones programadas y panel."""
import hashlib
from datetime import timedelta
from decimal import Decimal
from uuid import UUID

from django.core.cache import cache
from django.db.models import Count, DecimalField, ExpressionWrapper, F, Sum
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter
from rest_framework.views import APIView

from alerts.models import Alert
from audit.api import AuditLogSerializer
from audit.models import AuditLog
from common.api import OrgAutoSchema, OrgViewSet, UuidSerializer
from common.permissions import OrganizationMember
from common.tenancy import scoped
from inventory.models import StockItem, StockPolicy
from orders.models import Order, OrderStatus
from organizations.models import OrgRole
from warehouses.models import Location, Warehouse

from .models import ScheduledExport


class ScheduledExportSerializer(UuidSerializer):
    class Meta:
        model = ScheduledExport
        fields = ["uuid", "name", "report", "frequency", "enabled", "created_at"]
        read_only_fields = ["created_at"]


class ScheduledExportViewSet(OrgViewSet):
    write_role = OrgRole.ADMINISTRATOR
    queryset = ScheduledExport.objects.order_by("id")
    serializer_class = ScheduledExportSerializer


DashboardSerializer = inline_serializer("Dashboard", {
    "inventory_value": serializers.DecimalField(max_digits=18, decimal_places=2),
    "below_min": serializers.IntegerField(),
    "out_of_stock": serializers.IntegerField(),
    "orders_by_status": serializers.DictField(child=serializers.IntegerField()),
    "late_orders": serializers.IntegerField(),
    "expiring_lots": serializers.IntegerField(),
    "open_alerts": serializers.IntegerField(),
    "warehouses": inline_serializer("DashboardWarehouse", {
        "uuid": serializers.UUIDField(),
        "code": serializers.CharField(),
        "name": serializers.CharField(),
        "occupancy_pct": serializers.FloatField(),
    }, many=True),
    "recent_activity": AuditLogSerializer(many=True),
})


def _dashboard(access, warehouses, single):
    ids = [w.pk for w in warehouses]
    now, today = timezone.now(), timezone.localdate()
    stock = StockItem.objects.filter(location__zone__warehouse_id__in=ids)

    value = stock.filter(product__unit_cost__isnull=False).aggregate(
        v=Sum(ExpressionWrapper(F("on_hand") * F("product__unit_cost"), output_field=DecimalField()))
    )["v"] or Decimal(0)

    # Disponible por (producto, almacén) para decidir cada política de stock.
    available = {
        (r["product_id"], r["location__zone__warehouse_id"]): r["total"]
        for r in stock.sellable().values("product_id", "location__zone__warehouse_id")
        .annotate(total=Sum(F("on_hand") - F("reserved")))
    }
    below_min = out_of_stock = 0
    for policy in StockPolicy.objects.filter(warehouse_id__in=ids):
        total = available.get((policy.product_id, policy.warehouse_id), Decimal(0))
        below_min += policy.is_below_min(total)
        out_of_stock += total == 0

    lots = set()
    for warehouse in warehouses:
        lots.update(stock.filter(
            location__zone__warehouse=warehouse, on_hand__gt=0,
            lot__expires_at__lte=today + timedelta(days=warehouse.expiry_warning_days),
        ).values_list("lot_id", flat=True))

    orders = Order.objects.filter(organization=access.organization, warehouse_id__in=ids)
    locations = dict(Location.objects.filter(zone__warehouse_id__in=ids)
                     .values_list("zone__warehouse_id").annotate(n=Count("pk")))
    used = dict(Location.objects.filter(zone__warehouse_id__in=ids, stock_items__on_hand__gt=0)
                .values_list("zone__warehouse_id").annotate(n=Count("pk", distinct=True)))
    activity = scoped(AuditLog.objects.select_related("actor", "warehouse"), access)
    if single:
        activity = activity.filter(warehouse_id__in=ids)

    return {
        "inventory_value": f"{value:.2f}",
        "below_min": below_min,
        "out_of_stock": out_of_stock,
        "orders_by_status": dict(orders.values_list("status").annotate(n=Count("pk"))),
        "late_orders": orders.filter(status__in=[OrderStatus.PENDING, OrderStatus.PICKING], cutoff_at__lt=now).count(),
        "expiring_lots": len(lots),
        "open_alerts": Alert.objects.filter(warehouse_id__in=ids, resolved_at__isnull=True).count(),
        "warehouses": [
            {"uuid": str(w.uuid), "code": w.code, "name": w.name,
             "occupancy_pct": round(used.get(w.pk, 0) / locations[w.pk] * 100, 1) if locations.get(w.pk) else 0}
            for w in warehouses
        ],
        "recent_activity": AuditLogSerializer(activity.order_by("-seq")[:10], many=True).data,
    }


class DashboardView(APIView):
    permission_classes = [IsAuthenticated, OrganizationMember]
    schema = OrgAutoSchema()

    @extend_schema(
        parameters=[OpenApiParameter("warehouse", OpenApiTypes.UUID, required=False)],
        responses=DashboardSerializer,
    )
    def get(self, request):
        access = request.access
        warehouses = Warehouse.objects.filter(pk__in=access.visible_warehouse_ids()).order_by("code")
        requested = request.query_params.get("warehouse")
        if requested is not None:
            try:
                warehouses = warehouses.filter(uuid=UUID(requested))
            except ValueError:
                raise NotFound() from None
            if not warehouses:
                raise NotFound()
        warehouses = list(warehouses)
        # El rol y los roles por almacén van en la clave: si cambian, el panel cacheado ya no vale.
        roles = f"{access.role}|{sorted((str(k), v) for k, v in access.warehouse_roles.items())}"
        scope = hashlib.sha256(roles.encode()).hexdigest()[:12]
        key = (f"dashboard:{access.organization.uuid}:{access.membership.uuid}:{scope}:"
               f"{str(UUID(requested)) if requested is not None else 'all'}")
        # shortcut: TTL sin invalidar, cambia en ≤2 min; invalidar en los servicios si la app necesita tiempo real.
        return Response(cache.get_or_set(key, lambda: _dashboard(access, warehouses, requested is not None), 120))


router = SimpleRouter(trailing_slash=False)
router.register("scheduled-exports", ScheduledExportViewSet)
