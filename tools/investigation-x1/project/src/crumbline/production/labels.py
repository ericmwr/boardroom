"""Text of the labels on the bags."""

ALLERGENS = {"wheat", "rye", "spelt", "milk", "egg", "nuts", "sesame"}


def label(goods: str, grams: int, ingredients: list[str]) -> str:
    shown = ", ".join(f"**{i}**" if i in ALLERGENS else i for i in ingredients)
    return f"{goods}\n{grams} g\n{shown}"
