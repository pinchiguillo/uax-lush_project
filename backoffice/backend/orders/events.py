import uuid
from dataclasses import dataclass

from common.events import DomainEvent


@dataclass(frozen=True)
class OrderStatusChanged(DomainEvent):
    order_id: uuid.UUID
    warehouse_id: uuid.UUID
    old_status: str
    new_status: str
    actor_id: uuid.UUID | None = None
