from dataclasses import dataclass

from common.events import DomainEvent


@dataclass(frozen=True)
class StockMovementRecorded(DomainEvent):
    movement_id: int
    warehouse_id: int
    product_id: int
    movement_type: str
