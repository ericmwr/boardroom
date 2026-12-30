"""Settings in layers (decision 0009)."""

import os
import tomllib
from functools import cache
from pathlib import Path

FOLDER = Path(__file__).resolve().parents[2] / "config"


def _read(name: str) -> dict:
    with open(FOLDER / f"{name}.toml", "rb") as f:
        return tomllib.load(f)


def _layer(base: dict, top: dict) -> dict:
    """Values of `top` win; tables are joined key by key."""
    joined = dict(base)
    for key, value in top.items():
        if isinstance(value, dict) and isinstance(joined.get(key), dict):
            joined[key] = _layer(joined[key], value)
        else:
            joined[key] = value
    return joined


@cache
def settings() -> dict:
    values = _read("default")
    profile = os.environ.get("CRUMBLINE_PROFILE", "")
    if profile:
        values = _layer(values, _read(profile))
    return values
