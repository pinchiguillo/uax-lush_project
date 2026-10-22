from .base import ConnectorError, LogisticsConnector, ShipmentRequest
from .registry import register
from .transport import Transport, UrllibTransport


@register
class RestLogisticsConnector(LogisticsConnector):
    """Adapter for a logistics provider that exposes ``POST /shipments`` and ``GET /ping``."""

    platform = "rest-logistics"

    def __init__(self, *, base_url: str, api_key: str, transport: Transport | None = None) -> None:
        self._base = base_url.rstrip("/")
        self._headers = {"Authorization": f"Bearer {api_key}"}
        self._transport = transport or UrllibTransport()

    def validate_credentials(self) -> bool:
        try:
            self._transport.post(f"{self._base}/ping", {}, self._headers)
        except ConnectorError:
            return False
        return True

    def submit_shipment(self, shipment: ShipmentRequest) -> str:
        reply = self._transport.post(
            f"{self._base}/shipments",
            {
                "reference": shipment.order_code,
                "address": shipment.destination_address,
                "parcels": shipment.parcels,
            },
            self._headers,
        )
        try:
            return reply["tracking"]
        except KeyError:
            raise ConnectorError("The provider did not return a tracking reference") from None
