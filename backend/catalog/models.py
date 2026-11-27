from datetime import date, timedelta
from uuid import uuid4

from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q
from django.db.models.functions import Upper


class Category(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT, related_name="+")
    name = models.CharField(max_length=80)

    class Meta:
        verbose_name_plural = "categories"
        constraints = [
            models.UniqueConstraint(fields=["organization", "name"], name="category_name_unique_per_org",
                violation_error_message="A category with this name already exists in the organization."),
        ]

    def __str__(self) -> str:
        return self.name


class Supplier(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT, related_name="+")
    name = models.CharField(max_length=120)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["organization", "name"], name="supplier_name_unique_per_org",
                violation_error_message="A supplier with this name already exists in the organization."),
        ]

    def __str__(self) -> str:
        return self.name


class AbcClass(models.TextChoices):
    A = "A", "A, fast moving"
    B = "B", "B, medium"
    C = "C", "C, slow moving"


class Product(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT, related_name="+")
    sku = models.CharField(max_length=40)
    # GTIN-8, GTIN-12, GTIN-13 o GTIN-14. Texto, porque los ceros a la izquierda cuentan.
    ean = models.CharField(max_length=14, blank=True, db_index=True)
    name = models.CharField(max_length=200)
    category = models.ForeignKey(Category, null=True, blank=True, on_delete=models.PROTECT)
    supplier = models.ForeignKey(Supplier, null=True, blank=True, on_delete=models.PROTECT)
    abc_class = models.CharField(max_length=1, choices=AbcClass, default=AbcClass.C)
    image = models.ImageField(null=True, blank=True)
    unit_cost = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    units_per_pallet = models.PositiveIntegerField(null=True, blank=True, validators=[MinValueValidator(1)])
    unit_weight_kg = models.DecimalField(max_digits=9, decimal_places=3, null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(unit_cost__isnull=True) | Q(unit_cost__gte=0), name="product_unit_cost_not_negative",
                violation_error_message="The unit cost cannot be negative."
            ),
            models.CheckConstraint(
                condition=Q(unit_weight_kg__isnull=True) | Q(unit_weight_kg__gt=0), name="product_unit_weight_positive",
                violation_error_message="The unit weight must be greater than zero.",
            ),
            # El índice exacto sirve para las búsquedas. El de Upper hace que "ab-1" y "AB-1"
            # sean el mismo SKU dentro de la organización, como ya supone matches_sku.
            models.UniqueConstraint(fields=["organization", "sku"], name="product_sku_unique_per_org",
                violation_error_message="A product with this SKU already exists in the organization."),
            models.UniqueConstraint(
                Upper("sku"), "organization", name="product_sku_unique_ignoring_case_per_org",
                violation_error_message="A product with this SKU already exists in the organization."
            ),
            models.CheckConstraint(
                condition=Q(ean="") | Q(ean__regex=r"^[0-9]{8,14}$"),
                name="product_ean_is_digits",
                violation_error_message="The EAN must have between 8 and 14 digits.",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.sku} {self.name}"

    def matches_sku(self, sku: str) -> bool:
        return self.sku.casefold() == sku.strip().casefold()

    def matches_barcode(self, ean: str) -> bool:
        return bool(self.ean) and self.ean == ean.strip()


class Lot(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="lots")
    lot_code = models.CharField(max_length=40)
    expires_at = models.DateField(null=True, blank=True)
    supplier = models.ForeignKey(Supplier, null=True, blank=True, on_delete=models.PROTECT, related_name="lots")
    cold_chain = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["product", "lot_code"], name="lot_code_unique_per_product",
                violation_error_message="This product already has a lot with this code."),
        ]

    def __str__(self) -> str:
        return f"{self.product.sku} {self.lot_code}"

    def expires_within(self, days: int, today: date | None = None) -> bool:
        if self.expires_at is None:
            return False
        today = today or date.today()
        return self.expires_at <= today + timedelta(days=days)
