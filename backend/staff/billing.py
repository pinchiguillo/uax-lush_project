"""Facturas y panel de inicio del backoffice."""
from django.db.models import Count, F, Q
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, extend_schema, inline_serializer
from rest_framework import mixins, serializers, status
from rest_framework.decorators import action
from rest_framework.exceptions import APIException
from rest_framework.response import Response

from common.errors import Conflict
from common.permissions import HasStaffRole

from .api import BackofficeView, BackofficeViewSet, text_param, uuid_param
from .models import Invoice, InvoiceStatus, OrganizationAccount, OrganizationStatus
from .organizations import _near, accounts
from .signals import open_missing_accounts


class NotImplementedYet(APIException):
    status_code = status.HTTP_501_NOT_IMPLEMENTED
    default_detail = "Todavía no hay integración de pagos: no se ha cobrado nada."
    default_code = "not_implemented"


class BackofficeInvoiceSerializer(serializers.ModelSerializer):
    organization = serializers.UUIDField(source="organization.uuid")
    organization_name = serializers.CharField(source="organization.name")
    organization_code = serializers.CharField(source="organization.account.code")

    class Meta:
        model = Invoice
        fields = ["uuid", "code", "organization", "organization_name", "organization_code", "issued_on", "amount",
                  "status", "failure_reason", "attempts", "next_attempt_on", "note"]


class InvoiceViewSet(mixins.ListModelMixin, BackofficeViewSet):
    serializer_class = BackofficeInvoiceSerializer

    def get_queryset(self):
        qs = Invoice.objects.select_related("organization", "organization__account")
        params = self.request.query_params
        if params.get("status"):
            # Varios a la vez, como la pestaña «fallidas» (FAILED,RETRYING).
            statuses = params["status"].split(",")
            unknown = set(statuses) - set(InvoiceStatus.values)
            if unknown:
                raise serializers.ValidationError({"status": [f"Estado desconocido: {', '.join(sorted(unknown))}."]})
            qs = qs.filter(status__in=statuses)
        if organization := uuid_param(self.request, "organization"):
            qs = qs.filter(organization__uuid=organization)
        if q := text_param(self.request, "q"):
            qs = qs.filter(Q(code__icontains=q) | Q(organization__name__icontains=q)
                           | Q(organization__account__code__icontains=q))
        ordering = params.get("ordering", "-issued_on")
        if ordering.removeprefix("-") not in ("issued_on", "next_attempt_on", "amount"):
            raise serializers.ValidationError({"ordering": ["Usa issued_on, next_attempt_on o amount."]})
        field = F(ordering.removeprefix("-"))
        # code al final: un orden único, para que la paginación no repita ni pierda filas.
        return qs.order_by(field.desc(nulls_last=True) if ordering.startswith("-") else field.asc(nulls_last=True),
                           "code")

    @extend_schema(parameters=[
        OpenApiParameter("status", description=f"uno o varios separados por comas: {', '.join(InvoiceStatus.values)}"),
        OpenApiParameter("organization", description="uuid de la organización"),
        OpenApiParameter("q", description="código de factura, nombre o código de la organización"),
        OpenApiParameter("ordering", enum=["issued_on", "-issued_on", "next_attempt_on", "-next_attempt_on",
                                           "amount", "-amount"], description="por defecto, -issued_on"),
    ])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(request=None, responses={
        501: OpenApiResponse(inline_serializer("BackofficeRetryNotImplemented", {"detail": serializers.CharField()}),
                             description="Sin pasarela de pagos: no se ha cobrado nada."),
        409: OpenApiResponse(inline_serializer("BackofficeRetryConflict", {"detail": serializers.CharField()}),
                             description="La factura no admite más reintentos."),
    })
    @action(detail=True, methods=["post"], permission_classes=[HasStaffRole("staff:billing")])
    def retry(self, request, uuid=None):
        invoice = self.get_object()
        if invoice.next_attempt_on is None:
            raise Conflict("Esta factura ya no tiene reintentos automáticos.")
        # Sin pasarela de pagos no se cobra nada ni se audita: no ha pasado nada.
        raise NotImplementedYet()


class DashboardView(BackofficeView):
    @extend_schema(responses=inline_serializer("BackofficeDashboard", {
        "total": serializers.IntegerField(),
        "by_status": serializers.DictField(child=serializers.IntegerField()),
        "near_limit": serializers.IntegerField(),
        "failing_invoices": serializers.IntegerField(),
        "trials_ending": inline_serializer("BackofficeTrialEnding", {
            "uuid": serializers.UUIDField(), "code": serializers.CharField(), "name": serializers.CharField(),
            "trial_ends_on": serializers.DateField(),
        }, many=True),
    }))
    def get(self, request):
        open_missing_accounts()
        by_status = dict(OrganizationAccount.objects.values_list("status").annotate(n=Count("pk")).order_by())
        trials = (OrganizationAccount.objects.filter(status=OrganizationStatus.TRIAL,
                                                     trial_ends_on__gte=timezone.localdate())
                  .select_related("organization").order_by("trial_ends_on")[:5])
        return Response({
            "total": sum(by_status.values()),
            "by_status": {code: by_status.get(code, 0) for code in OrganizationStatus.values},
            "near_limit": accounts().filter(_near("used_warehouses", "max_warehouses")
                                            | _near("used_people", "max_people")).count(),
            "failing_invoices": Invoice.objects.filter(
                Q(status=InvoiceStatus.FAILED) | Q(status=InvoiceStatus.RETRYING)).count(),
            "trials_ending": [{"uuid": t.organization.uuid, "code": t.code, "name": t.organization.name,
                               "trial_ends_on": t.trial_ends_on} for t in trials],
        })
