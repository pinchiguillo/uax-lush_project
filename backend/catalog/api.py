"""Capa HTTP del catálogo: categorías, proveedores, productos y lotes."""
from django.db import transaction
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter

from common.api import OrgViewSet, UuidSerializer
from common.images import clear_image, delete_after_commit, replace_image
from common.storage import signed_url
from organizations.models import OrgRole
from organizations.services import audit

from .models import Category, Lot, Product, Supplier


class CategorySerializer(UuidSerializer):
    class Meta:
        model = Category
        fields = ["uuid", "name"]


class SupplierSerializer(UuidSerializer):
    class Meta:
        model = Supplier
        fields = ["uuid", "name"]


class ProductSerializer(UuidSerializer):
    image_url = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = ["uuid", "sku", "ean", "name", "category", "supplier", "abc_class", "unit_cost", "units_per_pallet", "unit_weight_kg",
                  "image_url"]

    def get_image_url(self, product) -> str | None:
        return signed_url(product.image.name) if product.image else None


class LotSerializer(UuidSerializer):
    class Meta:
        model = Lot
        fields = ["uuid", "product", "lot_code", "expires_at", "supplier", "cold_chain"]


class CategoryViewSet(OrgViewSet):
    write_role = OrgRole.MANAGER
    queryset = Category.objects.order_by("name")
    serializer_class = CategorySerializer


class SupplierViewSet(OrgViewSet):
    write_role = OrgRole.MANAGER
    queryset = Supplier.objects.order_by("name")
    serializer_class = SupplierSerializer


class ProductViewSet(OrgViewSet):
    write_role = OrgRole.MANAGER
    queryset = Product.objects.select_related("category", "supplier").order_by("sku")
    serializer_class = ProductSerializer

    def perform_destroy(self, instance):
        name = instance.image.name
        super().perform_destroy(instance)
        # Solo si el borrado se confirma; si falla (p. ej. PROTECT), la imagen se queda.
        delete_after_commit(name)

    @extend_schema(
        request={"multipart/form-data": {
            "type": "object", "properties": {"file": {"type": "string", "format": "binary"}}, "required": ["file"],
        }},
        responses=ProductSerializer,
    )
    @action(detail=True, methods=["put"], url_path="image", parser_classes=[MultiPartParser])
    def put_image(self, request, uuid=None):
        product = self.get_object()
        self._check_write(product)  # antes de guardar nada: un 403 no deja ficheros
        with transaction.atomic():
            replace_image(product, "image", request.FILES.get("file"), "products")
            audit("product.image.update", product, request.user, request.access.organization)
        return Response(self.get_serializer(product).data)

    @put_image.mapping.delete
    @extend_schema(responses={204: None})
    def delete_image(self, request, uuid=None):
        product = self.get_object()
        self._check_write(product)
        with transaction.atomic():
            if clear_image(product, "image"):
                audit("product.image.delete", product, request.user, request.access.organization)
        return Response(status=204)


class LotViewSet(OrgViewSet):
    write_role = OrgRole.MANAGER
    queryset = Lot.objects.select_related("product").order_by("id")
    serializer_class = LotSerializer


router = SimpleRouter(trailing_slash=False)
router.register("categories", CategoryViewSet)
router.register("suppliers", SupplierViewSet)
router.register("products", ProductViewSet)
router.register("lots", LotViewSet)
