import uuid
from datetime import date, timedelta

from django.db import models
from django.db.models import Q


class Category(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=80, unique=True)

    class Meta:
        verbose_name_plural = "categories"

    def __str__(self) -> str:
        return self.name


class Supplier(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=120, unique=True)

    def __str__(self) -> str:
        return self.name


class AbcClass(models.TextChoices):
    A = "A", "A, fast moving"
    B = "B", "B, medium"
    C = "C", "C, slow moving"


class Product(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    sku = models.CharField(max_length=40, unique=True)
    # GTIN-8, GTIN-12, GTIN-13 or GTIN-14. Text, because leading zeros are significant.
    ean = models.CharField(max_length=14, blank=True, db_index=True)
    name = models.CharField(max_length=200)
    category = models.ForeignKey(Category, null=True, blank=True, on_delete=models.PROTECT)
    supplier = models.ForeignKey(Supplier, null=True, blank=True, on_delete=models.PROTECT)
    abc_class = models.CharField(max_length=1, choices=AbcClass, default=AbcClass.C)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(ean="") | Q(ean__regex=r"^[0-9]{8,14}$"),
                name="product_ean_is_digits",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.sku} {self.name}"

    def matches_sku(self, sku: str) -> bool:
        return self.sku.casefold() == sku.strip().casefold()

    def matches_barcode(self, ean: str) -> bool:
        return bool(self.ean) and self.ean == ean.strip()


class Lot(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="lots")
    lot_code = models.CharField(max_length=40)
    expires_at = models.DateField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["product", "lot_code"], name="lot_code_unique_per_product"),
        ]

    def __str__(self) -> str:
        return f"{self.product.sku} {self.lot_code}"

    def expires_within(self, days: int, today: date | None = None) -> bool:
        if self.expires_at is None:
            return False
        today = today or date.today()
        return self.expires_at <= today + timedelta(days=days)
