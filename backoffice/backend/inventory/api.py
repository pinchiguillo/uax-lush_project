"""HTTP layer of the inventory module. Thin: validate, call the service, answer."""
from decimal import Decimal

from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from catalog.models import Product
from common.errors import DomainError
from warehouses.models import Location, Warehouse

from .services import StockSvc


class EntrySerializer(serializers.Serializer):
    warehouse = serializers.SlugRelatedField(slug_field="code", queryset=Warehouse.objects.all())
    location = serializers.SlugRelatedField(
        slug_field="code", queryset=Location.objects.select_related("zone")
    )
    sku = serializers.CharField(max_length=40)
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal("0.001"))
    lot_code = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    expires_at = serializers.DateField(required=False, allow_null=True, default=None)
    reference = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")

    def validate_sku(self, value):
        if not Product.objects.filter(sku=value).exists():
            raise serializers.ValidationError("Unknown SKU")
        return value


class StockEntryView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = EntrySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            movement = StockSvc().register_entry(actor=request.user, **serializer.validated_data)
        except DomainError as error:
            return Response({"detail": str(error), "code": type(error).__name__}, status=status.HTTP_409_CONFLICT)
        return Response({"movement": str(movement.pk)}, status=status.HTTP_201_CREATED)
