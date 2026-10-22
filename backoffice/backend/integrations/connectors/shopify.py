from .base import ConnectorError, EshopConnector, StockLevel
from .registry import register
from .transport import Transport, UrllibTransport

MUTATION = """
mutation($input: InventorySetQuantitiesInput!) {
  inventorySetQuantities(input: $input) { userErrors { field message } }
}
"""


@register
class ShopifyConnector(EshopConnector):
    """Adapter for the Shopify Admin GraphQL API.

    The payload follows the ``inventorySetQuantities`` mutation. It still has to be
    checked against a Shopify development store before the demonstration.
    """

    platform = "shopify"

    def __init__(
        self, *, shop_domain: str, access_token: str, location_gid: str,
        item_gids: dict[str, str], transport: Transport | None = None,
    ) -> None:
        self._url = f"https://{shop_domain}/admin/api/2025-07/graphql.json"
        self._headers = {"X-Shopify-Access-Token": access_token}
        self._location = location_gid
        self._items = item_gids  # SKU -> Shopify inventory item id
        self._transport = transport or UrllibTransport()

    def validate_credentials(self) -> bool:
        try:
            reply = self._transport.post(self._url, {"query": "{ shop { name } }"}, self._headers)
        except ConnectorError:
            return False
        return "errors" not in reply

    def sync_inventory(self, level: StockLevel) -> None:
        try:
            item = self._items[level.sku]
        except KeyError:
            message = f"SKU {level.sku} is not mapped to a Shopify inventory item"
            raise ConnectorError(message) from None
        quantity = {
            "inventoryItemId": item,
            "locationId": self._location,
            "quantity": int(level.available),
        }
        payload = {
            "query": MUTATION,
            "variables": {
                "input": {
                    "name": "available",
                    "reason": "correction",
                    "ignoreCompareQuantity": True,
                    "quantities": [quantity],
                }
            },
        }
        reply = self._transport.post(self._url, payload, self._headers)
        result = reply.get("data", {}).get("inventorySetQuantities", {})
        errors = reply.get("errors") or result.get("userErrors")
        if errors:
            raise ConnectorError(str(errors))
