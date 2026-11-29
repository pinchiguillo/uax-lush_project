"""Integraciones en el backoffice: el staff fija la referencia al secreto de cada conexión.

La app crea las conexiones pero no puede escribir `secret_ref` (#59): el secreto vive en AWS
Secrets Manager y ECS lo inyecta como variable de entorno, que solo configura el equipo.
"""
from django.db import transaction
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, serializers
from rest_framework.decorators import action
from rest_framework.response import Response

from common.permissions import HasStaffRole
from integrations.models import ChannelConnection

from .api import BackofficeReasonSerializer, BackofficeViewSet, record, uuid_param

# Solo variables con este prefijo: con un nombre libre, `secret_ref = "POSTGRES_PASSWORD"` haría
# que la integración enviara a una plataforma externa un secreto de la propia API.
SECRET_REF_PREFIX = "CHANNEL_SECRET_"


class BackofficeChannelConnectionSerializer(serializers.ModelSerializer):
    organization = serializers.UUIDField(source="organization.uuid")
    organization_name = serializers.CharField(source="organization.name")

    class Meta:
        model = ChannelConnection
        fields = ["uuid", "organization", "organization_name", "kind", "platform", "status", "secret_ref",
                  "created_at"]


class BackofficeSecretRefSerializer(BackofficeReasonSerializer):
    secret_ref = serializers.RegexField(
        rf"^{SECRET_REF_PREFIX}[A-Z0-9_]+$", max_length=80,
        error_messages={"invalid": f"Usa el nombre de una variable de entorno que empiece por {SECRET_REF_PREFIX}."},
    )


class ChannelConnectionViewSet(mixins.ListModelMixin, BackofficeViewSet):
    serializer_class = BackofficeChannelConnectionSerializer

    def get_queryset(self):
        qs = ChannelConnection.objects.select_related("organization").order_by("organization__name", "pk")
        if organization := uuid_param(self.request, "organization"):
            qs = qs.filter(organization__uuid=organization)
        return qs

    @extend_schema(parameters=[OpenApiParameter("organization", description="uuid de la organización")])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(request=BackofficeSecretRefSerializer, responses=BackofficeChannelConnectionSerializer)
    @action(detail=True, methods=["put"], url_path="secret-ref", permission_classes=[HasStaffRole()])
    def secret_ref(self, request, uuid=None):
        data = BackofficeSecretRefSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        with transaction.atomic():
            connection = ChannelConnection.objects.select_for_update().get(pk=self.get_object().pk)
            connection.secret_ref = data.validated_data["secret_ref"]
            connection.save(update_fields=["secret_ref"])
            # target_ref es la conexión: el nombre de la variable no sale en la auditoría que ven los clientes.
            record(request, "account.channel_secret_set", str(connection.uuid), connection.organization_id,
                   data.validated_data["reason"])
        return Response(BackofficeChannelConnectionSerializer(
            ChannelConnection.objects.select_related("organization").get(pk=connection.pk)).data)
