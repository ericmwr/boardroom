"""Cancellation rules. The tests run without a profile."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

from crumbline.model import Item, Kind, Order
from crumbline.services.cancel import cancel

ZONE = ZoneInfo("Europe/Copenhagen")


def order(kind: Kind) -> Order:
    return Order(1, "market", kind, date(2026, 7, 2), [Item("rye", 4, 480)])


def test_single_order_before_the_evening_is_free():
    assert cancel(order(Kind.SINGLE), datetime(2026, 7, 1, 17, 59, tzinfo=ZONE)) == 0


def test_single_order_after_the_evening_costs_half():
    assert cancel(order(Kind.SINGLE), datetime(2026, 7, 1, 18, 1, tzinfo=ZONE)) == 960


def test_standing_order_has_the_same_time():
    assert cancel(order(Kind.STANDING), datetime(2026, 7, 1, 17, 0, tzinfo=ZONE)) == 0
