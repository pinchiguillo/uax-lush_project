"""Auditoría en el backoffice: todas las entradas, con el tipo, el ticket y el objetivo ya resueltos.

El objetivo (la persona de una acción de seguridad o de una sesión de soporte) se resuelve aquí y
no se escribe en target_ref: la auditoría de una organización la ven también sus miembros.
"""
import re
from datetime import datetime
from uuid import UUID

from django.db.models import Q
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_field
from rest_framework import mixins, serializers

from accounts.models import User
from audit.models import AuditLog
from common.permissions import STAFF_ROLES

from .api import BackofficeViewSet, text_param, uuid_param
from .models import SupportSession

# Tipo de cada entrada según el prefijo de su acción (el frontend agrupa por tipo).
TYPES = {
    "account": "ACCOUNT", "plan": "PLAN", "security": "SECURITY", "support": "SUPPORT", "billing": "BILLING",
    "invitation": "SECURITY", "staff": "SECURITY",
}
TICKET = re.compile(r"^(SOP-\d{4})(?!\d)", re.IGNORECASE)
# Acciones cuyo target_ref es el uuid de una persona.
PERSON_ACTIONS = "security."


def _uuid(value: str) -> UUID | None:
    try:
        return UUID(value)
    except ValueError:
        return None


def _name(user) -> str:
    return user.get_full_name() or user.username


class BackofficeAuditPersonSerializer(serializers.Serializer):
    uuid = serializers.UUIDField()
    name = serializers.CharField()
    email = serializers.EmailField()


class BackofficeAuditActorSerializer(serializers.Serializer):
    uuid = serializers.UUIDField()
    name = serializers.CharField()


class BackofficeAuditSupportSerializer(serializers.Serializer):
    minutes = serializers.IntegerField()
    active = serializers.BooleanField()


class BackofficeAuditEventSerializer(serializers.ModelSerializer):
    actor = serializers.SerializerMethodField()
    organization = serializers.UUIDField(source="organization.uuid", allow_null=True, default=None)
    organization_name = serializers.CharField(source="organization.name", allow_null=True, default=None)
    type = serializers.SerializerMethodField()
    ticket = serializers.SerializerMethodField()
    person = serializers.SerializerMethodField()
    support = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = ["uuid", "seq", "occurred_at", "actor", "organization", "organization_name", "type", "action",
                  "target_ref", "reason", "ticket", "person", "support"]

    @extend_schema_field(BackofficeAuditActorSerializer(allow_null=True))
    def get_actor(self, entry):
        return {"uuid": entry.actor.uuid, "name": _name(entry.actor)} if entry.actor else None

    @extend_schema_field(serializers.ChoiceField(sorted(set(TYPES.values())), allow_null=True))
    def get_type(self, entry):
        return TYPES.get(entry.action.split(".", 1)[0])

    def get_ticket(self, entry) -> str:
        found = TICKET.match(entry.reason.strip())
        return found.group(1).upper() if found else ""

    def _session(self, entry):
        return self.context.get("sessions", {}).get(entry.target_ref) if entry.action.startswith("support.") else None

    @extend_schema_field(BackofficeAuditPersonSerializer(allow_null=True))
    def get_person(self, entry):
        """La persona afectada: la de la acción de seguridad o la vista en la sesión de soporte."""
        session = self._session(entry)
        user = session.person if session else (
            self.context.get("people", {}).get(entry.target_ref) if entry.action.startswith(PERSON_ACTIONS) else None)
        return {"uuid": user.uuid, "name": _name(user), "email": user.email} if user else None

    @extend_schema_field(BackofficeAuditSupportSerializer(allow_null=True))
    def get_support(self, entry):
        # Las sesiones de soporte son siempre de solo lectura: basta con la duración y si sigue abierta.
        session = self._session(entry)
        return {"minutes": session.minutes, "active": session.is_active} if session else None


class AuditEventViewSet(mixins.ListModelMixin, BackofficeViewSet):
    serializer_class = BackofficeAuditEventSerializer

    def get_queryset(self):
        qs = AuditLog.objects.select_related("actor", "organization").order_by("-seq")
        params = self.request.query_params
        if organization := uuid_param(self.request, "organization"):
            qs = qs.filter(organization__uuid=organization)
        if actor := uuid_param(self.request, "actor"):
            qs = qs.filter(actor__uuid=actor)
        if params.get("staff") in ("1", "true"):
            qs = qs.filter(actor__groups__name__in=STAFF_ROLES).distinct()
        # Un filtro por método: cada uno se lee y se prueba por separado.
        for apply_filter in (self._by_type, self._by_since, self._by_before, self._by_text):
            qs = apply_filter(qs, params)
        return qs

    @staticmethod
    def _by_type(qs, params):
        if not params.get("type"):
            return qs
        prefixes = [prefix for prefix, kind in TYPES.items() if kind == params["type"]]
        return qs.filter(Q(action__regex=rf"^({'|'.join(prefixes)})\.") if prefixes else Q(pk__in=[]))

    @staticmethod
    def _by_since(qs, params):
        if not params.get("since"):
            return qs
        try:
            return qs.filter(occurred_at__gte=datetime.fromisoformat(params["since"]))
        except ValueError:
            raise serializers.ValidationError({"since": ["Usa una fecha o fecha y hora ISO."]}) from None

    @staticmethod
    def _by_before(qs, params):
        # Cursor de «Cargar más»: lo nuevo entra por la cabeza y correría un offset.
        if not params.get("before"):
            return qs
        try:
            return qs.filter(seq__lt=int(params["before"]))
        except ValueError:
            raise serializers.ValidationError({"before": ["Usa un seq entero."]}) from None

    def _by_text(self, qs, params):
        if not (q := text_param(self.request, "q")):
            return qs
        # También por quien actuó y por la persona afectada (su uuid es el target_ref).
        people = User.objects.filter(Q(email__icontains=q) | Q(first_name__icontains=q)
                                     | Q(last_name__icontains=q) | Q(username__icontains=q))
        refs = [str(u) for u in people.values_list("uuid", flat=True)]
        sessions = [str(u) for u in SupportSession.objects.filter(person__in=people).values_list("uuid", flat=True)]
        return qs.filter(Q(action__icontains=q) | Q(target_ref__icontains=q) | Q(reason__icontains=q)
                         | Q(organization__name__icontains=q) | Q(actor__in=people) | Q(target_ref__in=refs + sessions))

    def get_serializer(self, *args, **kwargs):
        page = args[0] if args else None
        if page is not None:
            # Las personas y las sesiones de la página, en dos consultas y no una por fila.
            session_refs = [e.target_ref for e in page if e.action.startswith("support.") and _uuid(e.target_ref)]
            person_refs = [e.target_ref for e in page if e.action.startswith(PERSON_ACTIONS) and _uuid(e.target_ref)]
            context = kwargs.setdefault("context", self.get_serializer_context())
            context["sessions"] = {str(s.uuid): s for s in
                                   SupportSession.objects.filter(uuid__in=session_refs).select_related("person")}
            context["people"] = {str(u.uuid): u for u in User.objects.filter(uuid__in=person_refs)}
        return super().get_serializer(*args, **kwargs)

    @extend_schema(parameters=[
        OpenApiParameter("organization", description="uuid de la organización"),
        OpenApiParameter("actor", description="uuid de quien actuó"),
        OpenApiParameter("type", enum=sorted(set(TYPES.values()))),
        OpenApiParameter("since", description="fecha ISO: entradas desde entonces"),
        OpenApiParameter("before", int, description="seq: solo entradas anteriores a esa"),
        OpenApiParameter("staff", bool, description="solo acciones de quien hoy es staff"),
        OpenApiParameter("q", description="acción, objetivo, motivo, organización, quien actuó o persona afectada"),
    ])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)
