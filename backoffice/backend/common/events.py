"""In-process domain event bus (Observer pattern).

Producers publish an event and know nothing about who listens. Subscribers are
registered once at start-up, in the ``ready()`` method of their app. Handlers run
synchronously inside the caller's database transaction, so whatever they write
(an alert, an outbox row, an audit entry) commits or rolls back together with the
change that caused it. Handlers must never call external systems.
"""
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass


@dataclass(frozen=True)
class DomainEvent:
    """Base class of every event. Events are immutable facts."""


Handler = Callable[[DomainEvent], None]


class EventBus:
    def __init__(self) -> None:
        self._subscribers: dict[type[DomainEvent], list[Handler]] = defaultdict(list)

    def subscribe(self, event_type: type[DomainEvent], handler: Handler) -> None:
        if handler not in self._subscribers[event_type]:
            self._subscribers[event_type].append(handler)

    def unsubscribe(self, event_type: type[DomainEvent], handler: Handler) -> None:
        self._subscribers[event_type].remove(handler)

    def publish(self, event: DomainEvent) -> None:
        for handler in list(self._subscribers[type(event)]):
            handler(event)


# Bus shared by the whole process.
bus = EventBus()
