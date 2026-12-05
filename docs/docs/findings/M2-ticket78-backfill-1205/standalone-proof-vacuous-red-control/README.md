# The third vacuous pass this ticket produced, kept as the red control for the judge that now refuses it

Once `sukaan_b23_test` was normalised, a copy of it is normalised too — so this proof's ragged
state, which it had got for free since the ticket began, stopped existing. The run in this
directory is what that looked like **before the judge had a non-vacuity claim**:

```
  HOLDS     the backfill's scope IS the audit's own two arrays (0 sites)
  HOLDS     the dry run names the audited document count (0)
  HOLDS     the apply wrote exactly that count (0)
  HOLDS     A SECOND APPLY WROTE 0 (idempotent)
  HOLDS     every site's write count equalled its own absent count
  ... twelve claims, every one TRUE, and all of them about NOTHING
```

**Only one claim caught it** — `the fixture gate is GREEN after the backfill and RED once the down
script has run`, the claim the owner's ruling had put there hours earlier. Without that ruling this
run would have exited 0 and been committed as a proof.

This is the **third** instance of the class in this ticket's own tooling: the EJSON backup produced
two (a dump of 0 collections calling itself faithful, and a restore that dropped an empty
collection), and this is the third. So the rule now sits where the judging happens:

- `judge-backfill-roundtrip.mjs` asserts **`the scope is not EMPTY`** and **`the apply actually
  wrote something`** before anything else, and this directory's run is what it was written against:
  re-judged, it answers **`ROUND TRIP NOT PROVEN`, 14 of 17, exit 1**.
- `prove-backfill-roundtrip.sh` no longer depends on the live database being in the old state. It
  rebuilds the ragged state by replaying the **committed** fixture journal onto its own copy — the
  `_id`s are the fixture's and a copy preserves `_id` — so the 247 sites and 8438 writes are
  reconstructed from an artifact in the repository rather than from a database somebody might have
  changed. `backfill-optional-nulls-down.mjs` gained `--journal-is-for-a-copy-of-this-database` for
  exactly that, spelled at length so it cannot be mistaken for a convenience.

The lesson generalised: **a proof whose red arm comes from the environment stops being a proof the
day the environment is fixed** — and the thing it was built to fix is what fixes it.
