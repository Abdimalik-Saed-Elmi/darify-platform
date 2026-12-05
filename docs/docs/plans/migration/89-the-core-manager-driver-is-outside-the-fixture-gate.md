# 89 — The fixture-state gate does not cover `retake-core-manager.sh`, and `main` says it does

**Found by the post-backfill verification wave, 5 December 2026.** Recorded as **cause F17** in
`docs/docs/findings/BROKEN-81-CAUSES.md`.

Ticket 78's gate, `apps/api/scripts/m2/gate-fixture-normalised.mjs`, refuses a lane that loads from
a source where a missing field and an explicit null are still different things. It reaches the fleet
through two wiring points: `copy-source-collections.mjs`, which every lane that copies the shared
fixture into its own `m2_*_src` passes through, and `retake-port66-lane.sh`'s `source` step.

**`retake-core-manager.sh` goes through neither.** It is its own body, it exports
`M2_SOURCE_MONGO_URL` / `M2_SOURCE_MONGO_DB` (default `sukaan_b23_test`), and
`migrate-core-manager.mjs` reads those **directly** — no lane copy is ever made, so there is nothing
for `copy-source-collections.mjs` to gate. Measured on `origin/main` `70272a4f`:

```
git show origin/main:apps/api/scripts/m2/retake-core-manager.sh | grep -c gate-fixture-normalised   -> 0
git show origin/main:apps/api/scripts/m2/retake-core-manager.sh | grep -c copy-source-collections   -> 0
```

**The fix is already written and it is not on `main`.** PR #67's round-2 review found this hole and
closed it: a gate call before that driver's `migrate` step, with an `M2_CM_FIXTURE_GATE=report`
escape so a deliberate ragged run can still be taken. That hunk exists on the **rebased** ticket-78
line (`0e17dfa3`, where the same grep is `1`), and **PR #67 was merged from the pre-rebase line**.
So `main` has the hole and its fix sits on a commit no ref points at.

**And `main` carries a comment saying there is no hole.** `copy-source-collections.mjs` still reads
"the gate is on the one thing every lane must pass through" — a sentence the rebased line had
already corrected to "22 of the 23 drivers, not all of them". A reader checking whether the fleet is
covered is told it is. That is the part that makes this worth a ticket rather than a commit: the
wrong claim is more durable than the missing call.

**Why it is not fixed in the wave that found it.** A lane-driver edit is proved by a **boot**, not
by a diff or by `tsc` — so it needs its own change with its own run, both ways: the gate red on a
source put back to the ragged state, and green on the normalised one. The wave instead took the
reading **by hand** for its own `core-manager` run and committed it beside that lane
(`post-backfill-wave/core-manager/04b-fixture-gate-BY-HAND.json`: `sukaan_b23_test`, **FIXTURE
NORMALISED**, 487 of 487 sites fully present, 0 ragged, exit 0). A reading a human remembered to
take is not a gate, which is exactly why this ticket exists.

## What to build

- Recover the gate call into `retake-core-manager.sh` (the hunk is on `0e17dfa3`; it is one `if has
  migrate` block) and prove it **both ways** on a lane-local source copy, per ticket 78's own
  discipline — red on a ragged copy, green once the backfill has run.
- Correct `copy-source-collections.mjs`'s comment to say what is true: the gate is on 22 of the 23
  drivers, and name the one it is not on and why.
- **Then count, rather than assert:** a check that enumerates `retake-*.sh` and refuses any driver
  that reads a source without passing through the gate. "Every lane is covered" has now been wrong
  twice (7 of 20 before PR #67, 22 of 23 after), both times in a sentence nobody could test.

**Blocked by:** nothing. The gate, its prover and its both-ways harness are all on `main` already.

## Acceptance criteria

- [ ] `retake-core-manager.sh` refuses a ragged source (exit non-zero, every ragged site named) and
      passes on a normalised one, each proven by a real run and not by `tsc`
- [ ] `M2_CM_FIXTURE_GATE=report` reports without enforcing, proven by a run on a ragged copy
- [ ] a check enumerates the drivers and fails if any reads an ungated source; it exits 1 with the
      gate call removed and 0 with it restored
- [ ] no comment in the repository claims the gate covers every lane unless that check proves it
