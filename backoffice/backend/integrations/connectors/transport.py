import json
import urllib.error
import urllib.request
from typing import Protocol

from .base import ConnectorError


class Transport(Protocol):
    def post(self, url: str, payload: dict, headers: dict[str, str]) -> dict: ...


class UrllibTransport:
    """Default transport. Tests replace it with a fake one, so they never touch the network."""

    def __init__(self, timeout: float = 5.0) -> None:
        self._timeout = timeout

    def post(self, url: str, payload: dict, headers: dict[str, str]) -> dict:
        request = urllib.request.Request(
            url,
            data=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json", **headers},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self._timeout) as response:
                return json.loads(response.read() or b"{}")
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
            raise ConnectorError(str(error)) from error
