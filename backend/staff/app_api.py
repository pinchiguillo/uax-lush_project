"""Lo que la app (no el backoffice) lee de la cuenta de su organización."""
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from common.api import OrgAutoSchema
from common.permissions import OrganizationMember
from organizations.models import Membership
from organizations.services import live_invitations
from warehouses.models import Warehouse

from .models import OrganizationStatus
from .plans import Plan, limits


class PlanSerializer(serializers.Serializer):
    plan = serializers.ChoiceField(Plan.choices)
    status = serializers.ChoiceField(OrganizationStatus.choices)
    trial_ends_on = serializers.DateField(allow_null=True)
    price = serializers.IntegerField()
    max_warehouses = serializers.IntegerField()
    max_people = serializers.IntegerField()
    warehouses = serializers.IntegerField()
    people = serializers.IntegerField()
    pending_invitations = serializers.IntegerField()


class PlanView(APIView):
    permission_classes = [IsAuthenticated, OrganizationMember]
    schema = OrgAutoSchema()

    @extend_schema(responses=PlanSerializer)
    def get(self, request):
        org = request.access.organization
        return Response({
            **limits(org),
            "warehouses": Warehouse.objects.filter(organization=org).count(),
            "people": Membership.objects.filter(organization=org).count(),
            "pending_invitations": live_invitations(org).count(),
        })
