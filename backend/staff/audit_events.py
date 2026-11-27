"""Auditoría en el backoffice: todas las entradas, con el tipo, el ticket y el modo ya resueltos."""
import re
from datetime import datetime

from django.db.models import Q
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_field
from rest_framework import mixins, serializers

from audit.models import AuditLog
from common.permissions import STAFF_ROLES

from .api import BackofficeViewSet, uuid_param
from .models import SupportSession

# Tipo de cada entrada según el prefijo de su acción (el frontend agrupa por tipo).
TYPES = {
    "account": "ACCOUNT", "plan": "PLAN", "security": "SECURITY", "support": "SUPPORT", "billing": "BILLING",
    "invitation": "SECURITY", "staff": "SECURITY",
}
TICKET = re.compile(r"^(SOP-\d{4})(?!\d)", re.IGNORECASE)


class BackofficeAuditEventSerializer(serializers.ModelSerializer):
    actor = serializers.SerializerMethodField()
    organization = serializers.UUIDField(source="organization.uuid", allow_null=True, default=None)
    organization_name = serializers.CharField(source="organization.name", allow_null=True, default=None)
    type = serializers.SerializerMethodField()
    ticket = serializers.SerializerMethodField()
    support_minutes = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = ["uuid", "seq", "occurred_at", "actor", "organization", "organization_name", "type", "action",
                  "target_ref", "reason", "ticket", "support_minutes"]

    @extend_schema_field(serializers.DictField(allow_null=True))
    def get_actor(self, entry):
        if entry.actor is None:
            return None
        return {"uuid": entry.actor.uuid, "name": entry.actor.get_full_name() or entry.actor.username}

    @extend_schema_field(serializers.ChoiceField(sorted(set(TYPES.values())), allow_null=True))
    def get_type(self, entry):
        return TYPES.get(entry.action.split(".", 1)[0])

    def get_ticket(self, entry) -> str:
        found = TICKET.match(entry.reason.strip())
        return found.group(1).upper() if found else ""

    def get_support_minutes(self, entry) -> int | None:
        # Duración de la sesión de soporte en las entradas support.*; el modo siempre es solo lectura.
        session = self.context.get("sessions", {}).get(entry.target_ref)
        return session.minutes if session else None


class AuditEventViewSet(mixins.ListModelMixin, BackofficeViewSet):
    serializer_class = BackofficeAuditEventSerializer

    def get_queryset(self):
        qs = AuditLog.objects.select_related("actor", "organization").order_by("-seq")
        params = self.request.query_params
        if organization := uuid_param(self.request, "organization"):
            qs = qs.filter(organization__uuid=organization)
        if actor := uuid_param(self.request, "actor"):
            qs = qs.filter(actor__uuid=actor)
        if params.get("type"):
            prefixes = [prefix for prefix, kind in TYPES.items() if kind == params["type"]]
            qs = qs.filter(Q(action__regex=rf"^({'|'.join(prefixes)})\.") if prefixes else Q(pk__in=[]))
        if params.get("since"):
            try:
                qs = qs.filter(occurred_at__gte=datetime.fromisoformat(params["since"]))
            except ValueError:
                raise serializers.ValidationError({"since": ["Use an ISO date or datetime."]}) from None
        if params.get("staff") in ("1", "true"):
            qs = qs.filter(actor__groups__name__in=STAFF_ROLES).distinct()
        if params.get("q"):
            q = params["q"].strip()
            qs = qs.filter(Q(action__icontains=q) | Q(target_ref__icontains=q) | Q(reason__icontains=q)
                           | Q(organization__name__icontains=q))
        return qs

    def get_serializer(self, *args, **kwargs):
        page = args[0] if args else None
        if page is not None:
            refs = [entry.target_ref for entry in page if entry.action.startswith("support.")]
            sessions = {str(s.uuid): s for s in SupportSession.objects.filter(uuid__in=refs)}
            kwargs.setdefault("context", self.get_serializer_context())["sessions"] = sessions
        return super().get_serializer(*args, **kwargs)

    @extend_schema(parameters=[
        OpenApiParameter("organization", description="uuid de la organización"),
        OpenApiParameter("actor", description="uuid de quien actuó"),
        OpenApiParameter("type", enum=sorted(set(TYPES.values()))),
        OpenApiParameter("since", description="fecha ISO: entradas desde entonces"),
        OpenApiParameter("staff", bool, description="solo acciones del staff"),
        OpenApiParameter("q", description="acción, objetivo, motivo u organización"),
    ])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)
