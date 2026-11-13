"""Capa HTTP del catálogo: categorías, proveedores, productos y lotes."""
from rest_framework.routers import SimpleRouter

from common.api import UuidSerializer, UuidViewSet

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
    class Meta:
        model = Product
        fields = ["uuid", "sku", "ean", "name", "category", "supplier", "abc_class"]


class LotSerializer(UuidSerializer):
    class Meta:
        model = Lot
        fields = ["uuid", "product", "lot_code", "expires_at"]


class CategoryViewSet(UuidViewSet):
    queryset = Category.objects.order_by("name")
    serializer_class = CategorySerializer


class SupplierViewSet(UuidViewSet):
    queryset = Supplier.objects.order_by("name")
    serializer_class = SupplierSerializer


class ProductViewSet(UuidViewSet):
    queryset = Product.objects.select_related("category", "supplier").order_by("sku")
    serializer_class = ProductSerializer


class LotViewSet(UuidViewSet):
    queryset = Lot.objects.select_related("product").order_by("id")
    serializer_class = LotSerializer


router = SimpleRouter(trailing_slash=False)
router.register("categories", CategoryViewSet)
router.register("suppliers", SupplierViewSet)
router.register("products", ProductViewSet)
router.register("lots", LotViewSet)
