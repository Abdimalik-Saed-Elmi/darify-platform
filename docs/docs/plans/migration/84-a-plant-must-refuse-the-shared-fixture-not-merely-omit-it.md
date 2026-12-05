# 84 — A plant must REFUSE the shared fixture, not merely omit the variable that reaches it

**The claim as it stands today.** Every plant script carries a comment of this shape
(`plant-building-less-unit.mjs:7-10`, `plant-utility-actor-and-bills.mjs:17-20`):

> It writes the LANE'S OWN SOURCE COPY ONLY … NEVER `sukaan_b23_test` (which this process cannot
> even reach: no `M2_SOURCE_*` variable is read here).

**That is an assertion about an absence, not a guard.** Measured 5 Dec: **zero** of the seven plant
scripts on main (`plant-building-less-unit.mjs`, `plant-core-manager.sh`,
`plant-global-platform.sh`, `plant-isset-source.mjs`, `plant-null-ordering.sh`,
`plant-tenancy-people.sh`, `plant-utility-actor-and-bills.mjs`) contains any check on port 27017,
and `retake-port66-lane.sh:146` exports `M2_SOURCE_MONGO_DB="sukaan_b23_test"` **into the plant's own
environment**. So the safety property holds only as long as nobody adds one environment read. The
day somebody does, the comment becomes false and nothing says so.

**Why this is worth its own ticket.** The shared fixture is the reference for every lane and every
coverage claim in Phase 1. A plant that wrote to it would not merely corrupt one run: it would make
every later comparison agree with a planted reality, and the agreement would look like success.
Ticket 78's backfill is the only sanctioned writer, and it is gated on the fixture having no readers
precisely because a half-written fixture poisons measurements silently.

## What to build

- One shared refusal, used by every plant: **exit non-zero before any write** when the target
  connection resolves to the shared fixture — by database name (`sukaan_b23_test`) **and** by
  port/host (27017 on localhost), since either alone can be wrong. The refusal must name itself in
  the message, so a future worker sees why it stopped.
- Applied to all seven plants, and required of any new one: a plant without the refusal should fail
  a sweep, the way an unregistered `partialFilterExpression` site now reddens its own gate.
- **Proven both ways:** pointed at a lane copy it proceeds (exit 0); pointed at the shared fixture
  it refuses (non-zero) **before writing anything** — verified by the fixture's own fingerprint
  being byte-identical after the refusal.
- Replace the comments that assert the absence with a sentence naming the enforced guard. An
  invariant that is not enforced must not be written as one — the same rule that PR #61's review
  applied to the collation generator's "can only remove a difference" claim.

**Blocked by:** nothing, but coordinate with ticket 78: its backfill is the sanctioned writer and
must not be caught by this refusal.

## Acceptance criteria

- [ ] One shared refusal helper, checking database name AND host/port, refusing before any write
- [ ] All seven plants use it; a sweep reddens on a plant that does not
- [ ] Both arms proven: proceeds on a lane copy, refuses on the fixture, fixture fingerprint
      unchanged after the refusal
- [ ] The asserting comments replaced with a statement of the enforced guard
- [ ] Ticket 78's backfill confirmed unaffected
