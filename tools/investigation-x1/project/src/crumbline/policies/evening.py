from datetime import time

from .base import CancellationPolicy


class EveningPolicy(CancellationPolicy):
    """Free until 18:00, then half of the value (requirement: cancellations)."""

    free_until = time(18, 0)
    share_percent = 50
