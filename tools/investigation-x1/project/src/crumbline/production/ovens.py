"""Order of the baking runs."""

from ..settings import settings

BAKING_MINUTES = {"rye": 55, "wheat": 38, "roll": 17, "spelt": 42}


def plan(runs: list[str], start_minute: int = 0) -> list[tuple[int, str]]:
    cleaning = settings()["ovens"]["cleaning_minutes"]
    at, before, result = start_minute, None, []
    for goods in runs:
        if before is not None and before != goods:
            at += cleaning
        result.append((at, goods))
        at += BAKING_MINUTES[goods]
        before = goods
    return result
