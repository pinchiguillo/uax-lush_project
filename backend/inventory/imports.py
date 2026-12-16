"""Alta de artículos en bloque: categoría, producto, política y entrada de stock, todo o nada."""
from django.db import transaction
from rest_framework import serializers

from catalog.models import Category, Product
from common.errors import DomainError
from organizations.services import audit_many
from warehouses.models import Location, Warehouse

from .models import StockPolicy
from .services import StockSvc

# Tope por petición: la validación hace unas pocas consultas por fila.
MAX_ITEMS = 1000
# Los nombres de las columnas tal como se ven en la app, para los errores de formato.
FIELD_LABELS = {"sku": "SKU", "name": "nombre", "category": "categoría", "warehouse": "almacén",
                "location": "ubicación", "quantity": "cantidad", "min_qty": "mínimo", "unit_cost": "coste unitario"}


class ImportItemSerializer(serializers.Serializer):
    sku = serializers.CharField(max_length=40)
    # Solo hacen falta si el SKU es nuevo en la organización.
    name = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    category = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    warehouse = serializers.CharField(help_text="código del almacén")
    location = serializers.CharField(help_text="código completo de la ubicación")
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=0)
    min_qty = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=0)
    unit_cost = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False, allow_null=True)


class ImportSerializer(serializers.Serializer):
    items = ImportItemSerializer(many=True, allow_empty=False, max_length=MAX_ITEMS)


def _first_message(detail) -> str:
    """El primer texto de un error de DRF, que puede venir anidado en listas y diccionarios."""
    if isinstance(detail, dict):
        return _first_message(next(iter(detail.values())))
    if isinstance(detail, list):
        return _first_message(detail[0])
    return str(detail)


class ImportSvc:
    """`context` es el de la vista: los serializers del catálogo lo usan para la organización y el ámbito."""

    def __init__(self, context, stock: StockSvc | None = None) -> None:
        self._context = context
        self._organization = context["request"].access.organization
        self._stock = stock or StockSvc()

    @staticmethod
    def parse(data) -> list[dict]:
        """El cuerpo validado; un error de formato de una fila sale como «Artículo N: campo: motivo»."""
        body = ImportSerializer(data=data)
        if body.is_valid():
            return body.validated_data["items"]
        # DRF da los errores de una lista anidada por índice de fila: {1: {"quantity": [...]}}.
        errors = body.errors.get("items")
        if isinstance(errors, dict) and errors and all(isinstance(i, int) for i in errors):
            raise serializers.ValidationError({"items": [
                f"Artículo {i + 1}: {FIELD_LABELS.get(field, field)}: {_first_message(messages)}"
                for i, row in sorted(errors.items()) for field, messages in row.items()
            ]})
        raise serializers.ValidationError(body.errors)

    def check(self, items: list[dict]) -> list[dict]:
        """Valida todas las filas antes de escribir nada; devuelve cada fila con su almacén, ubicación y producto."""
        errors, rows, seen, new_skus = [], [], set(), set()
        # Solo los almacenes que ve quien importa: los demás no existen para él (no se filtran por el 400).
        visible = Warehouse.objects.filter(
            organization=self._organization, pk__in=self._context["request"].access.visible_warehouse_ids()
        )
        for n, item in enumerate(items, start=1):
            sku = item["sku"].strip()
            warehouse = visible.filter(code=item["warehouse"].strip()).first()
            if warehouse is None:
                errors.append(f"Artículo {n}: no existe el almacén {item['warehouse']}.")
                continue
            location = Location.objects.filter(zone__warehouse=warehouse, code=item["location"].strip()).first()
            if location is None:
                errors.append(f"Artículo {n}: la ubicación {item['location']} no está en {warehouse.code}.")
                continue
            if item["quantity"] > 0 and location.is_blocked:
                errors.append(f"Artículo {n}: la ubicación {location.code} está bloqueada.")
                continue
            if (warehouse.pk, sku) in seen:
                errors.append(f"Artículo {n}: el SKU {sku} está repetido para {warehouse.code}.")
                continue
            seen.add((warehouse.pk, sku))
            product = Product.objects.filter(organization=self._organization, sku=sku).first()
            if product and StockPolicy.objects.filter(product=product, warehouse=warehouse).exists():
                errors.append(f"Artículo {n}: el SKU {sku} ya existe en {warehouse.code}.")
                continue
            if product is None and sku not in new_skus:
                if not item["name"].strip() or not item["category"].strip():
                    errors.append(f"Artículo {n}: el SKU {sku} es nuevo y necesita nombre y categoría.")
                    continue
                new_skus.add(sku)
            rows.append({**item, "n": n, "sku": sku, "warehouse": warehouse, "location": location})
        if errors:
            raise serializers.ValidationError({"items": errors})
        return rows

    @transaction.atomic
    def import_items(self, rows: list[dict], actor) -> int:
        """`rows` sale de check(). Si una fila falla al guardarse, se deshace la importación entera."""
        from catalog.api import CategorySerializer, ProductSerializer  # catalog.api importa inventory.api
        from .api import StockPolicySerializer

        for row in rows:
            try:
                product = Product.objects.filter(organization=self._organization, sku=row["sku"]).first()
                if product is None:
                    name = row["category"].strip()
                    category = Category.objects.filter(organization=self._organization, name__iexact=name).first()
                    if category is None:
                        category = self._save(CategorySerializer, {"name": name})
                    product = self._save(ProductSerializer, {
                        "sku": row["sku"], "name": row["name"].strip(), "category": str(category.uuid),
                        **({"unit_cost": row["unit_cost"]} if row.get("unit_cost") is not None else {}),
                    })
                self._save(StockPolicySerializer, {
                    "product": str(product.uuid), "warehouse": str(row["warehouse"].uuid),
                    "min_qty": row["min_qty"], "max_qty": max(row["min_qty"], row["quantity"]),
                })
            except serializers.ValidationError as error:
                raise serializers.ValidationError(
                    {"items": [f"Artículo {row['n']}: {_first_message(error.detail)}"]}
                ) from error
        # Las entradas, como en una recepción: todas las ubicaciones de golpe y después en su orden.
        entries = sorted((r for r in rows if r["quantity"] > 0), key=lambda r: r["location"].pk)
        self._stock._lock_locations([r["location"].pk for r in entries])
        movements = []
        for r in entries:
            try:
                movements.append(self._stock.register_entry(
                    warehouse=r["warehouse"], sku=r["sku"], quantity=r["quantity"], location=r["location"],
                    actor=actor, reference="Alta de artículo",
                ))
            except DomainError as error:
                # Lo que cambie entre la validación y el bloqueo (una ubicación bloqueada justo ahora).
                raise serializers.ValidationError({"items": [f"Artículo {r['n']}: {error}"]}) from error
        # La auditoría bloquea AuditHead: va al final, después de todas las filas de stock, y de una vez.
        audit_many("stock.entry", [(m, m.warehouse_id) for m in movements], actor, self._organization)
        return len(rows)

    def _save(self, serializer_class, data):
        serializer = serializer_class(data=data, context=self._context)
        serializer.is_valid(raise_exception=True)
        return serializer.save()
