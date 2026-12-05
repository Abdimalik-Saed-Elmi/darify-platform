# The resources released, and a POSITIVE proof the shared fixture was not written to

## 1. `sukaan_b23_test` is exactly as it was — measured, not asserted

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

**Kept on purpose:** the worktree `C:/dev/t78-wt` and its own `node_modules`. The shared-fixture
step still has to run from it, and those modules are this worktree's own — **never a junction or a
symlink to a shared one**, which once deleted the `node_modules` and pnpm store of sixteen
worktrees through a junction during a `worktree remove --force`.

**Two hangs worth recording, because both were twenty-minute lessons in a script that was supposed
to take seconds.** A `/dev/tcp` probe of a **closed** port sits on a SYN timeout on Windows, so
every probe now has a three-second ceiling; and a `MongoClient` that sends `shutdown: 1` **never
exits** — the connection drops, the client is never closed, and node keeps the event loop alive —
so that call now runs under `timeout 10` and ends with an explicit `process.exit(0)`.
