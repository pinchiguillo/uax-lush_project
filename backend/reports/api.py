"""Capa HTTP de los informes: exportaciones programadas y panel."""
import hashlib
from datetime import timedelta
from decimal import Decimal
from uuid import UUID

from django.core.cache import cache
from django.db.models import Avg, Count, DecimalField, DurationField, ExpressionWrapper, F, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError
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
from catalog.models import AbcClass
from inventory.models import (
    AdjustmentStatus, CountLine, MovementType, StockAdjustment, StockItem, StockMovement, StockPolicy,
)
from orders.models import Order, OrderStatus
from receiving.models import Reception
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


def _visible(request):
    """Almacenes visibles (o el pedido con ?warehouse) y la parte de la clave de caché que los identifica."""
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
    # El rol y los roles por almacén van en la clave: si cambian, lo cacheado ya no vale.
    roles = f"{access.role}|{sorted((str(k), v) for k, v in access.warehouse_roles.items())}"
    scope = hashlib.sha256(roles.encode()).hexdigest()[:12]
    key = (f"{access.organization.uuid}:{access.membership.uuid}:{scope}:"
           f"{str(UUID(requested)) if requested is not None else 'all'}")
    return access, list(warehouses), requested is not None, key


class DashboardView(APIView):
    permission_classes = [IsAuthenticated, OrganizationMember]
    schema = OrgAutoSchema()

    @extend_schema(
        parameters=[OpenApiParameter("warehouse", OpenApiTypes.UUID, required=False)],
        responses=DashboardSerializer,
    )
    def get(self, request):
        access, warehouses, single, key = _visible(request)
        # shortcut: TTL sin invalidar, cambia en ≤2 min; invalidar en los servicios si la app necesita tiempo real.
        return Response(cache.get_or_set(f"dashboard:{key}", lambda: _dashboard(access, warehouses, single), 120))


AnalyticsSerializer = inline_serializer("ReportAnalytics", {
    "days": serializers.IntegerField(),
    "since": serializers.DateTimeField(),
    "rotation_days": serializers.FloatField(allow_null=True),
    "abc": inline_serializer("AnalyticsAbc", {
        "abc_class": serializers.CharField(),
        "products": serializers.IntegerField(),
        "exit_lines": serializers.IntegerField(),
        "exit_lines_pct": serializers.FloatField(),
        "locations": serializers.IntegerField(),
        "count_accuracy_pct": serializers.FloatField(allow_null=True),
    }, many=True),
    "shrinkage": inline_serializer("AnalyticsShrinkage", {
        "reason": serializers.CharField(),
        "warehouse": serializers.CharField(),
        "incidents": serializers.IntegerField(),
        "units": serializers.DecimalField(max_digits=18, decimal_places=3),
        "value": serializers.DecimalField(max_digits=18, decimal_places=2),
    }, many=True),
    "warehouses": inline_serializer("AnalyticsWarehouse", {
        "uuid": serializers.UUIDField(),
        "reception_delay_minutes": serializers.FloatField(allow_null=True),
        "orders_shipped": serializers.IntegerField(),
        "shipped_per_day": serializers.FloatField(),
    }, many=True),
})

ANALYTICS_DAYS = (7, 30, 90)
COUNT_CORRECTION = "COUNT_CORRECTION"


def _analytics(warehouses, days, now):
    ids = [w.pk for w in warehouses]
    since = now - timedelta(days=days)
    stock = StockItem.objects.filter(location__zone__warehouse_id__in=ids, on_hand__gt=0)
    exits = StockMovement.objects.filter(warehouse_id__in=ids, occurred_at__gte=since)
    cost = Coalesce("product__unit_cost", Decimal(0))

    on_hand = StockItem.objects.filter(location__zone__warehouse_id__in=ids).aggregate(t=Sum("on_hand"))["t"] or 0
    out = exits.filter(movement_type__in=[MovementType.EXIT, MovementType.TRANSFER_OUT]).aggregate(t=Sum("quantity"))["t"]
    rotation = round(float(on_hand) / (float(out) / days), 1) if out else None

    products = dict(stock.values_list("product__abc_class").annotate(n=Count("product", distinct=True)))
    locations = dict(stock.values_list("product__abc_class").annotate(n=Count("location", distinct=True)))
    lines = dict(exits.filter(movement_type=MovementType.EXIT).values_list("product__abc_class").annotate(n=Count("pk")))
    counted = CountLine.objects.filter(
        count__warehouse_id__in=ids, count__created_at__gte=since, counted_qty__isnull=False,
    ).values_list("product__abc_class").annotate(n=Count("pk"), ok=Count("pk", filter=Q(counted_qty=F("expected_qty"))))
    accuracy = {c: round(ok / n * 100, 1) for c, n, ok in counted}
    total_lines = sum(lines.values())
    abc = [{
        "abc_class": c, "products": products.get(c, 0), "exit_lines": lines.get(c, 0),
        "exit_lines_pct": round(lines.get(c, 0) / total_lines * 100, 1) if total_lines else 0,
        "locations": locations.get(c, 0), "count_accuracy_pct": accuracy.get(c),
    } for c in AbcClass.values]

    # Mermas: ajustes aprobados a la baja más las correcciones de recuento de salida.
    loss = {}

    def add(reason, code, incidents, units, value):
        row = loss.setdefault((reason, code), {"reason": reason, "warehouse": code, "incidents": 0, "units": 0, "value": 0})
        row["incidents"] += incidents
        row["units"] += units
        row["value"] += value

    adjustments = StockAdjustment.objects.filter(
        status=AdjustmentStatus.APPROVED, delta__lt=0, decided_at__gte=since,
        stock_item__location__zone__warehouse_id__in=ids,
    ).values_list("reason", "stock_item__location__zone__warehouse__code").annotate(
        n=Count("pk"), units=-Sum("delta"),
        value=-Sum(ExpressionWrapper(F("delta") * Coalesce("stock_item__product__unit_cost", Decimal(0)),
                                     output_field=DecimalField())),
    )
    for reason, code, n, units, value in adjustments:
        add(reason, code, n, units, value)
    corrections = exits.filter(movement_type=COUNT_CORRECTION, from_location__isnull=False).values_list(
        "warehouse__code").annotate(
        n=Count("pk"), units=Sum("quantity"),
        value=Sum(ExpressionWrapper(F("quantity") * cost, output_field=DecimalField())),
    )
    for code, n, units, value in corrections:
        add(COUNT_CORRECTION, code, n, units, value)

    delay = dict(Reception.objects.filter(warehouse_id__in=ids, received_at__gte=since)
                 .values_list("warehouse_id").annotate(
        d=Avg(ExpressionWrapper(F("received_at") - F("expected_at"), output_field=DurationField()))))
    shipped = dict(Order.objects.filter(warehouse_id__in=ids, shipped_at__gte=since)
                   .values_list("warehouse_id").annotate(n=Count("pk")))
    return {
        "days": days, "since": since, "rotation_days": rotation, "abc": abc,
        "shrinkage": [{**r, "units": f"{r['units']:.3f}", "value": f"{r['value']:.2f}"}
                      for r in sorted(loss.values(), key=lambda r: (r["warehouse"], r["reason"]))],
        "warehouses": [{
            "uuid": str(w.uuid),
            "reception_delay_minutes": round(delay[w.pk].total_seconds() / 60, 1) if w.pk in delay else None,
            "orders_shipped": shipped.get(w.pk, 0),
            "shipped_per_day": round(shipped.get(w.pk, 0) / days, 2),
        } for w in warehouses],
    }


class AnalyticsView(APIView):
    permission_classes = [IsAuthenticated, OrganizationMember]
    schema = OrgAutoSchema()

    @extend_schema(
        parameters=[OpenApiParameter("days", OpenApiTypes.INT, enum=ANALYTICS_DAYS, required=False),
                    OpenApiParameter("warehouse", OpenApiTypes.UUID, required=False)],
        responses=AnalyticsSerializer,
    )
    def get(self, request):
        try:
            days = int(request.query_params.get("days", 30))
        except ValueError:
            days = 0
        if days not in ANALYTICS_DAYS:
            raise ValidationError({"days": "Must be 7, 30 or 90."})
        _, warehouses, _, key = _visible(request)
        return Response(cache.get_or_set(
            f"analytics:{key}:{days}", lambda: _analytics(warehouses, days, timezone.now()), 120))


router = SimpleRouter(trailing_slash=False)
router.register("scheduled-exports", ScheduledExportViewSet)
