from decimal import Decimal

from django.test import SimpleTestCase

from integrations.connectors import (
    Connector, ConnectorError, EshopConnector, LogisticsConnector, ShipmentRequest, StockLevel, build_connector,
)
from integrations.connectors.registry import registered_platforms
from integrations.connectors.rest_logistics import RestLogisticsConnector
from integrations.connectors.shopify import ShopifyConnector


class FakeTransport:
    """Records the calls and answers with a fixed reply."""

    def __init__(self, reply=None):
        self.reply, self.calls = reply or {}, []

    def post(self, url, payload, headers):
        self.calls.append((url, payload, headers))
        if isinstance(self.reply, Exception):
            raise self.reply
        return self.reply


def shopify(transport):
    return ShopifyConnector(
        shop_domain="demo.myshopify.com", access_token="t", location_gid="gid://shopify/Location/1",
        item_gids={"SKU-1": "gid://shopify/InventoryItem/9"}, transport=transport,
    )


class RegistryTests(SimpleTestCase):
    def test_adapters_are_found_by_platform_name(self):
        self.assertEqual({"shopify", "rest-logistics"} <= set(registered_platforms()), True)
        connector = build_connector("rest-logistics", base_url="https://x.test", api_key="k")
        self.assertIsInstance(connector, RestLogisticsConnector)

    def test_unknown_platform(self):
        with self.assertRaises(LookupError):
            build_connector("nope")


class PortContractTests(SimpleTestCase):
    """Every adapter has to honour the port it implements."""

    def test_adapters_implement_their_ports(self):
        self.assertTrue(issubclass(ShopifyConnector, EshopConnector))
        self.assertTrue(issubclass(RestLogisticsConnector, LogisticsConnector))
        self.assertTrue(issubclass(EshopConnector, Connector))

    def test_a_port_cannot_be_instantiated(self):
        with self.assertRaises(TypeError):
            EshopConnector()


class ShopifyConnectorTests(SimpleTestCase):
    level = StockLevel(sku="SKU-1", warehouse_code="WH1", available=Decimal("7.000"))

    def test_sends_the_absolute_quantity(self):
        transport = FakeTransport({"data": {"inventorySetQuantities": {"userErrors": []}}})
        shopify(transport).sync_inventory(self.level)
        url, payload, headers = transport.calls[0]
        quantity = payload["variables"]["input"]["quantities"][0]
        self.assertEqual((quantity["quantity"], quantity["inventoryItemId"]), (7, "gid://shopify/InventoryItem/9"))
        self.assertEqual(headers, {"X-Shopify-Access-Token": "t"})
        self.assertTrue(url.startswith("https://demo.myshopify.com/admin/api/"))

    def test_user_errors_become_connector_errors(self):
        transport = FakeTransport({"data": {"inventorySetQuantities": {"userErrors": [{"message": "bad"}]}}})
        with self.assertRaises(ConnectorError):
            shopify(transport).sync_inventory(self.level)

    def test_unmapped_sku(self):
        with self.assertRaises(ConnectorError):
            shopify(FakeTransport()).sync_inventory(StockLevel("OTHER", "WH1", Decimal("1")))

    def test_validate_credentials(self):
        self.assertTrue(shopify(FakeTransport({"data": {}})).validate_credentials())
        self.assertFalse(shopify(FakeTransport(ConnectorError("401"))).validate_credentials())
        self.assertFalse(shopify(FakeTransport({"errors": "denied"})).validate_credentials())


class RestLogisticsTests(SimpleTestCase):
    shipment = ShipmentRequest(order_code="ORD-1", destination_address="Calle Mayor 1", parcels=2)

    def test_returns_the_tracking_reference(self):
        transport = FakeTransport({"tracking": "TRK-77"})
        connector = RestLogisticsConnector(base_url="https://x.test/", api_key="k", transport=transport)
        self.assertEqual(connector.submit_shipment(self.shipment), "TRK-77")
        self.assertEqual(transport.calls[0][0], "https://x.test/shipments")
        self.assertEqual(transport.calls[0][1]["parcels"], 2)

    def test_missing_tracking_is_an_error(self):
        connector = RestLogisticsConnector(base_url="https://x.test", api_key="k", transport=FakeTransport({}))
        with self.assertRaises(ConnectorError):
            connector.submit_shipment(self.shipment)
