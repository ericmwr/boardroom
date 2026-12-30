"""Chooses the rule for an order by its kind."""

from ..model import Order
from ..settings import settings
from .base import CancellationPolicy
from .evening import EveningPolicy
from .noon import NoonPolicy

POLICIES: dict[str, type[CancellationPolicy]] = {"evening": EveningPolicy, "noon": NoonPolicy}


def policy_for(order: Order) -> CancellationPolicy:
    return POLICIES[settings()["cancellation"][order.kind.value]]()
