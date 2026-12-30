"""Which days a branch is open."""

from datetime import date, timedelta

from .settings import settings

NAMES = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def is_open(branch: str, day: date) -> bool:
    return NAMES[day.weekday()] not in settings()["branches"][branch]["closed"]


def last_opening_day_before(branch: str, day: date) -> date:
    day -= timedelta(days=1)
    while not is_open(branch, day):
        day -= timedelta(days=1)
    return day
