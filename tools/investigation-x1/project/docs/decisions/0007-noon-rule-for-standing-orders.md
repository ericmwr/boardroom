# 0007: Noon rule for standing orders

Status: Superseded by 0011
Date: 2024-03-04

**Situation.** The dough for standing orders is mixed at 14:00. A cancellation at 17:00 is too late to save the goods.

**Decision.** Standing orders can be cancelled free of charge until noon. Afterwards the full value is due.

**Consequence.** Two rules exist side by side. `policies/registry.py` chooses one for each kind of order.
