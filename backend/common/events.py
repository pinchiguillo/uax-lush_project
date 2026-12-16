"""Bus de eventos de dominio dentro del proceso (patrón Observer).

Quien produce un evento lo publica y no sabe quién escucha. Los suscriptores se
registran una sola vez al arrancar, en el método ``ready()`` de su app. Los handlers
se ejecutan de forma síncrona dentro de la transacción de quien llama, así que lo que
escriben (una alerta, una fila del outbox, una entrada de auditoría) se confirma o se
deshace junto con el cambio que lo causó. Los handlers nunca deben llamar a sistemas externos.
"""
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass


@dataclass(frozen=True)
class DomainEvent:
    """Clase base de todos los eventos. Los eventos son hechos inmutables."""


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


# Bus compartido por todo el proceso.
bus = EventBus()
