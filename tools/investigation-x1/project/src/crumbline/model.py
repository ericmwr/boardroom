"""The things the rest of the program talks about."""

from dataclasses import dataclass, field
from datetime import date, datetime
from enum import Enum


class Kind(Enum):
    SINGLE = "single"
    STANDING = "standing"


class State(Enum):
    OPEN = "open"
    CANCELLED = "cancelled"
    COLLECTED = "collected"


@dataclass
class Item:
    goods: str
    pieces: int
    cents_each: int


@dataclass
class Order:
    number: int
    branch: str
    kind: Kind
    collection_day: date
    items: list[Item] = field(default_factory=list)
    discount_percent: int = 0
    state: State = State.OPEN
    cancelled_at: datetime | None = None
    fee_cents: int = 0

    @property
    def value_cents(self) -> int:
        full = sum(i.pieces * i.cents_each for i in self.items)
        return full - (full * self.discount_percent) // 100
