"""How much dough each kind of bread needs."""

GRAMS_EACH = {"rye": 1100, "wheat": 820, "roll": 65, "spelt": 940}
LOSS_PERCENT = 4


def grams_needed(pieces: dict[str, int]) -> dict[str, int]:
    return {goods: n * GRAMS_EACH[goods] * (100 + LOSS_PERCENT) // 100 for goods, n in pieces.items()}
