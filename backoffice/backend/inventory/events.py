import uuid
from dataclasses import dataclass

from common.events import DomainEvent


@dataclass(frozen=True)
class StockMovementRecorded(DomainEvent):
    movement_id: uuid.UUID
    warehouse_id: uuid.UUID
    product_id: uuid.UUID
    movement_type: str
