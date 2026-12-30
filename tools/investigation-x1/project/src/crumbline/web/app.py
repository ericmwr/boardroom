"""Requests of the web shop."""

from datetime import datetime, timezone

from ..services.cancel import NotPossible, cancel
from ..services.mails import confirmation
from .storage import orders


def application(method: str, path: str) -> tuple[int, dict]:
    parts = path.strip("/").split("/")
    if len(parts) < 2 or parts[0] != "orders" or not parts[1].isdigit():
        return 404, {}
    order = orders().get(int(parts[1]))
    if order is None:
        return 404, {}
    if method == "GET" and len(parts) == 2:
        return 200, {"state": order.state.value, "value": order.value_cents}
    if method == "GET" and parts[2:] == ["confirmation"]:
        return 200, confirmation(order)
    if method == "POST" and parts[2:] == ["cancel"]:
        try:
            fee = cancel(order, datetime.now(timezone.utc))
        except NotPossible as e:
            return 409, {"reason": str(e)}
        return 200, {"state": order.state.value, "fee": fee}
    return 405, {}
