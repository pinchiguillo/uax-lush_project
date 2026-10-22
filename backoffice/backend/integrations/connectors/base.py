"""Ports (abstract interfaces) that the rest of the system uses to reach outside.

Nothing in this file depends on Django or on a particular platform. Services and
the outbox publisher only know these classes, never Shopify or a carrier.
"""
from abc import ABC, abstractmethod
from dataclasses import dataclass
from decimal import Decimal
from typing import ClassVar


class ConnectorError(Exception):
    """The platform refused the call or could not be reached. The caller may retry."""


@dataclass(frozen=True)
class StockLevel:
    sku: str
    warehouse_code: str
    available: Decimal


@dataclass(frozen=True)
class ShipmentRequest:
    order_code: str
    destination_address: str
    parcels: int = 1


class Connector(ABC):
    platform: ClassVar[str]

    @abstractmethod
    def validate_credentials(self) -> bool:
        """True when the platform accepts the stored credentials."""


class EshopConnector(Connector):
    """Sales channel that has to see the stock of the warehouse."""

    @abstractmethod
    def sync_inventory(self, level: StockLevel) -> None: ...


class LogisticsConnector(Connector):
    """Carrier or logistics provider that collects the shipments."""

    @abstractmethod
    def submit_shipment(self, shipment: ShipmentRequest) -> str:
        """Returns the tracking reference given by the provider."""
