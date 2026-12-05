# Every lane of this wave records the tree it ran on, before and after

**The rule the wave already had, aimed one level lower.** A lane nobody re-ran is a lane nobody
checked — and **a lane whose tree moved mid-run is a lane nobody checked either.** The second half
is not hypothetical: the four lanes first started for this wave were abandoned precisely because a
rebase had to land on the branch they were running from, and lane output left in `C:/dev/t78-wave`
spans that window. None of it was collected, and no verdict was read out of it.

## What the guard is

`00-tree-before.txt` and `00-tree-after.txt` are written immediately before and after each lane's
driver, and `00-tree-verdict.txt` compares them. Each snapshot holds:

* `HEAD` — the commit the driver's code came from;
* `dirty` — a sha256 over `git status --porcelain`, so an uncommitted edit counts as movement;
* `git hash-object` of the files a lane's answer actually depends on: the lane driver,
  `retake-port66-lane.sh`, `scripts/postgres-boot/apply-raw-ddl.js`, the lane's own
  `expected-differences-<lane>.json`, `scripts/held-routes.json` and
  `scripts/owner-ruled-differences.json`.

A lane whose two snapshots differ is marked **TREE MOVED UNDER THIS RUN — the evidence is NOT a
verdict**, and re-run. A lane whose snapshots agree carries, in its own evidence directory, the
commit and the file identities its verdict is a verdict *about*.

## Why `git status` and an mtime cannot do this job

A rebase leaves the worktree **clean**, so `git status` reports nothing wrong afterwards; and an
mtime moves when nothing in the content changed. Both are wrong in both directions. Only the
content identities answer — `git hash-object <file>` against the snapshot taken before the run.

## Why `apply-raw-ddl.js` is in the list by name

Because it is the file that decides whether the compared PostgreSQL side has ticket 64's option C
at all. Its report is the proof, and it is kept per lane:

* a report naming **one** file, `0002_raw_ddl_prisma_cannot_express.sql`, with **no** `collation`
  or `generatedCompanions` section, is the **pre-ticket-64** runner — that lane's PostgreSQL side
  has every text column at the database collation, and any route ordering by a text column will
  differ from MongoDB's byte order;
* a report naming **three** files with `collation.verdict` and `generatedCompanions.verdict` both
  `PASS` is the runner main carries, and that is the only shape this wave accepts.

The three suppliers routes are the ones this distinction decides, so the distinction is recorded
rather than assumed.
