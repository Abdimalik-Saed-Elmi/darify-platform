# The resources released, and a POSITIVE proof the shared fixture was not written to

> **THIS SECTION IS NOW HISTORY, AND DELIBERATELY KEPT.** It was the proof that this ticket had NOT
> written to the shared fixture. On 5 December the owner released the fixture and the backfill was
> applied to it, so the fixture is now **normalised** and the figures below are what it held
> **before** that write. The write itself, its verified backup and its journal are in
> `../fixture-write/` and `../fixture-backup/`; the gate that keeps the new state is in
> `../fixture-gate/`. Nothing below is edited, because a measurement that was true when it was
> taken is not made false by what happened next — it is made DATED, and the date is what this note
> adds.

## 1. `sukaan_b23_test` was exactly as it was, until the owner released it — measured, not asserted

"I did not write to it" is a claim about a database, so it is judged on the database. The audit was
re-run against the shared fixture, **read-only, after everything above had finished**
(`02-shared-fixture-audit-after.json`, exit 0), and compared field by field with the copy committed
on main before this branch existed
(`docs/docs/findings/M2-optional-scalar-audit-1205/optional-scalar-audit.json`):

| | now | committed on main |
|---|---|---|
| optional scalar sites in `schema.prisma` | 754 | 754 |
| measured sites | 487 | 487 |
| fully present | 240 | 240 |
| **RAGGED** | **78** (1738 docs) | **78** (1738 docs) |
| **ABSENT FROM EVERY DOCUMENT** | **169** (6700 docs) | **169** (6700 docs) |
| sites in empty collections | 267 | 267 |

**And the 247-site list itself is identical, site for site, with each site's own missing/total.**

This is the strongest form the claim can take: had the backfill run against the shared fixture,
`raggedSites` and `absentFromEveryDocumentSites` would both read **0** and `fullyPresent` would
read **487** — which is exactly what the lane copies report after it
(`../standalone-proof/08-audit-after.json`). They do not.

## 2. Every resource released, each proved by ASKING rather than by an exit code

`bash apps/api/scripts/m2/cleanup-ticket-78-resources.sh <out.txt>` → **exit 0**
(`01-resources-released.txt`). The pattern throughout is to ask the thing itself: the **port** is
asked whether it listens, the **container** is asked which databases it holds, the **filesystem**
is asked whether the dbpath is there — never the exit code of the command that was supposed to
remove it.

- **mongods 27451–27458**: all eight ports **FREE**.
- **dbpaths**: `C:/dev/t78-dbs/{mongo,mongo2,p66-ar-a,p66-ar-b,p66-ar-c,p66-ar-d,p66-hrm-e,p66-hrm-e2,p66-hrm-f}`
  and the parent `C:/dev/t78-dbs` — **GONE**.
- **PostgreSQL**: `t78_*` count **6 → 0**, read back from `pg_database` in the `sukaan-pg`
  container after the drops.
- **the throwaway gate clone** `C:/dev/t78-gate` — **GONE**.

**Kept on purpose**, and now named in the script's own output so the next reader does not remove
it: `C:/dev/t78-fixture-backup/ejson`, the EJSON dump of `sukaan_b23_test` **as it was before the
backfill** — 8 MB, verified **by restore** (146 collections, 452 indexes, 0 differences). The
committed journal reverses the 8438 writes and is the normal way back; this dump is the way back
from anything the journal cannot describe. It is not committed, because it is the whole fixture.

**And one defect in this very script, found by running it.** It wrote its own log **into
`C:/dev/t78-evidence`** and then deleted that directory: the log vanished mid-run, and the copy
taken afterwards silently picked up the **previous** run's file — a record of a run that did not
happen, produced by the cleanup of a ticket whose whole subject is evidence that measures nothing.
The script now **refuses** a log path inside the directory it deletes (exit 2, proved both ways).

**Also kept on purpose:** the worktree `C:/dev/t78-wt` and its own `node_modules`. The shared-fixture
step still has to run from it, and those modules are this worktree's own — **never a junction or a
symlink to a shared one**, which once deleted the `node_modules` and pnpm store of sixteen
worktrees through a junction during a `worktree remove --force`.

**Two hangs worth recording, because both were twenty-minute lessons in a script that was supposed
to take seconds.** A `/dev/tcp` probe of a **closed** port sits on a SYN timeout on Windows, so
every probe now has a three-second ceiling; and a `MongoClient` that sends `shutdown: 1` **never
exits** — the connection drops, the client is never closed, and node keeps the event loop alive —
so that call now runs under `timeout 10` and ends with an explicit `process.exit(0)`.
