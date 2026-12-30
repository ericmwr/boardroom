"""Turns standing orders into orders for one week."""

from dataclasses import dataclass
from datetime import date, timedelta

from ..model import Item, Kind, Order


@dataclass
class StandingOrder:
    branch: str
    weekday: int
    items: list[Item]
    paused: bool = False


def orders_for_week(monday: date, standing: list[StandingOrder], first_number: int) -> list[Order]:
    orders = []
    for s in standing:
        if s.paused:
            continue
        day = monday + timedelta(days=s.weekday)
        orders.append(Order(first_number + len(orders), s.branch, Kind.STANDING, day, list(s.items)))
    return orders
