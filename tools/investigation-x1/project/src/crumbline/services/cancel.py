"""Cancelling an order."""

from datetime import datetime

from ..model import Order, State
from ..policies import policy_for


class NotPossible(Exception):
    pass


def cancel(order: Order, now: datetime) -> int:
    """Marks the order and returns the fee in cents."""
    if order.state is not State.OPEN:
        raise NotPossible(order.state.value)
    order.fee_cents = policy_for(order).fee_cents(order, now)
    order.state = State.CANCELLED
    order.cancelled_at = now
    return order.fee_cents
