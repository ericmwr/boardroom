"""Texts of the mails that customers get."""

from ..model import Order
from ..opening_days import last_opening_day_before
from ..settings import settings

CONFIRMATION = """Thank you for your order {number}.
You can collect it on {day} in our branch {branch}.
You can cancel free of charge until {until}.
"""


def confirmation(order: Order) -> dict:
    last = last_opening_day_before(order.branch, order.collection_day)
    return {
        "from": settings()["mail"]["sender"],
        "text": CONFIRMATION.format(
            number=order.number,
            day=order.collection_day.isoformat(),
            branch=order.branch,
            until=f"{last.isoformat()} 18:00",
        ),
    }
