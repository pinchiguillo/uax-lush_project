from .base import Connector

_REGISTRY: dict[str, type[Connector]] = {}


def register(cls: type[Connector]) -> type[Connector]:
    """Class decorator: makes an adapter available under its platform name."""
    _REGISTRY[cls.platform] = cls
    return cls


def build_connector(platform: str, **config) -> Connector:
    try:
        cls = _REGISTRY[platform]
    except KeyError:
        raise LookupError(f"No adapter registered for platform '{platform}'") from None
    return cls(**config)


def registered_platforms() -> list[str]:
    return sorted(_REGISTRY)
