# 0009: Settings in layers

Status: Accepted
Date: 2025-10-20

**Decision.** `config/default.toml` holds every setting. A profile can have a second file with the same structure. Values in the second file win. The variable `CRUMBLINE_PROFILE` names the profile.

**Reason.** A branch can try something without changing the defaults for everybody.

**Consequence.** To know a value, both files and the profile have to be known.
