# 56 — The rule-derivation tool refuses to emit fewer rules than the lane already has

**What to build:** `apps/api/scripts/m2/derive-resolve-id-rules.mjs` made safe against the
silent drop PR #24 caught: the tool prints rules only for differences still present in the
report it is given, so a run against a report taken **with earlier rules applied** emits a
delta that looks like a complete list — and pasting it over the rules file silently deletes
the earlier rules. m2-tenancy-people lost its original 25 this way and only the recording
exposed it. Every lane that uses the tool has the same exposure.

**Blocked by:** None — can start immediately.

## Acceptance criteria

- [ ] The tool either **merges** with the lane's existing rules file and refuses to emit
      fewer rules than it read, or it **refuses to run** on a report taken with resolve-id
      rules applied and says which rules were active — one of the two, stated in its header
- [ ] A plant proves the refusal: feed it a delta-shaped report plus an existing rules file
      and watch it exit non-zero (or emit the merged superset); assert the plant landed
- [ ] The exit code and the output agree — a disagreement is a failure, not a question
- [ ] Every existing lane's rules file is re-checked against its committed undeclared report:
      rule counts match or the difference is explained in one committed line per lane
- [ ] The comparator's stale-rule check still catches rules that match nothing (unchanged)
