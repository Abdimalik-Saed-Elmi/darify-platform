# 75 — The reads-wrote-nothing gate watches only the model set, and is not wired in

**What is wrong, both halves measured in PR #56's review:**

1. `apps/api/scripts/m2/reads-wrote-nothing-port66.mjs:4` takes its watch list from
   `model-set-<lane>.json` via `P66_MONGO_MODELS`. **An undeclared model is therefore
   unwatched** — the gate cannot see a write into a collection the lane never declared.
2. `grep -c reads-wrote-nothing apps/api/scripts/m2/retake-core-manager.sh` = **0**. It is not a
   step of that lane's retake at all, so for core-manager it never ran.

**Measured scope (3 Dec), so the audit does not start from scratch:** nine `retake-*.sh` drivers
contain no reference to the gate, but that is not nine blind lanes. The SHARED driver
`retake-port66-lane.sh` does carry it (5 references), and the lanes that delegate to the shared
driver inherit it: `retake-accounting.sh` and `retake-pos.sh` both delegate. `retake-core-manager.sh`
delegates **0** times — it is a standalone driver, which is exactly why this lane was unwatched.
The audit's real question per driver is therefore *standalone or delegating*, not *mentions the gate*.

**The proof case is PR #56.** `RentalProfile` was undeclared, the assignment GET wrote 42
`pm_rental_profiles` rows during each comparator run, and nothing noticed. Had the gate run and
watched all collections, the write would have surfaced on 25 November instead of 3 December —
and the two `500/500` requests would have been read as the fixture gap they were, not as two
broken units.

**The one-line lesson, now evidenced:** an undeclared model is not just uncopied, it is unwatched.

## What to build

- The watch list comes from the **schema**, not the model set. At minimum, the set's complement
  must be reported rather than silently skipped, so an undeclared model is a loud absence.
- The gate becomes a step of `retake-core-manager.sh` and of every lane driver that lacks it
  (audit all `retake-*.sh`).
- Proven both ways, as every gate here is: a planted write into a declared model reddens it, and
  — the case that matters — a planted write into an UNDECLARED model reddens it too. A gate that
  cannot answer must say so and fail (RUN.md §6), never pass vacuously.

**Blocked by:** none. Pairs with ticket 74, which fixes the write this gate should have caught.

## Acceptance criteria

- [ ] Watch list derived from the schema (or the complement reported), committed with its measurement
- [ ] A planted write into an undeclared model turns the gate red; verdict from the exit code
- [ ] The gate is a step of every lane driver; the audit of `retake-*.sh` committed
- [ ] One affected lane re-run with the gate in place, exit codes quoted
