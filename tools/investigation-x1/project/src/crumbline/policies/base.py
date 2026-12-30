"""What every cancellation rule can answer."""

from datetime import datetime, time
from zoneinfo import ZoneInfo

from ..model import Order
from ..opening_days import last_opening_day_before
from ..settings import settings


class CancellationPolicy:
    free_until: time
    share_percent: int

    def deadline(self, order: Order) -> datetime:
        zone = ZoneInfo(settings()["branches"][order.branch]["time_zone"])
        day = last_opening_day_before(order.branch, order.collection_day)
        return datetime.combine(day, self.free_until, tzinfo=zone)

    def fee_cents(self, order: Order, at: datetime) -> int:
        if at <= self.deadline(order):
            return 0
        return (order.value_cents * self.share_percent + 50) // 100
