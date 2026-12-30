from datetime import time

from .base import CancellationPolicy


class NoonPolicy(CancellationPolicy):
    """Free until 12:00, then the full value (decision 0007)."""

    free_until = time(12, 0)
    share_percent = 100
