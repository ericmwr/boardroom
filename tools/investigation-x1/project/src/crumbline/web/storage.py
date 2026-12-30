"""Orders in memory. The real storage is chosen at start-up by the hosting company's package."""

from ..model import Order

_orders: dict[int, Order] = {}


def orders() -> dict[int, Order]:
    return _orders


def add(order: Order) -> None:
    _orders[order.number] = order
