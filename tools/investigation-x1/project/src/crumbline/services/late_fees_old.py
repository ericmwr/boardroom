"""Fee table from before release 4.0. Kept for old invoices; no other module uses it."""

OLD_SHARE_PERCENT = {"single": 30, "standing": 60}


def old_fee_cents(kind: str, value_cents: int) -> int:
    return value_cents * OLD_SHARE_PERCENT[kind] // 100
