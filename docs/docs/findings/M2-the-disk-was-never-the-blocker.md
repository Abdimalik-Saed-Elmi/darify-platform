# M2 step 3 — the machine holds eight workers today, and three cycle pages were wrong about why it could not

**26 Nov 2026, 03:18–04:0x · branch `m2-coverage-lane3` · nothing landed on `main`.**

The owner's 14:30 brief, M2 step 3, in its own words:

> **One mongod, one Postgres database and one named worktree per worker. That is what sets how
> many run at once — ports and disks, not thinking. Measure how many the machine holds and use
> that number.**

Three cycle pages — 00:18, 01:18, 02:18 — reported *"free disk on `C:` is 5.4 / 5.3 / 5.08 GB,
still falling"* and used it as the reason M2's remaining work was out of reach. **Not one of them
carried a number for what a worker costs.** A falling figure divided by nothing is not a
measurement; it is a worry with a decimal point on it. This measures the divisor.

---

## The answer

| term | bytes | measured from |
|---|---|---|
| `worktreeCheckout` | **188.4 MiB** | `C:/dev/sukaan-wt/m2-core-manager` |
| `mongoDbpath` | **235.4 MiB** | `C:/dev/m2-accounting-mongo` |
| `laneOutdir` | **46.3 MiB** | `C:/dev/sukaan-wt/m2-financial-manager/.m2out` |
| `pgDatabase` | **31.5 MiB** | `sukaan-pg:m2_financial_manager_pg` |
| **per worker** | **501.6 MiB** | the sum |

Free on `C:` at the moment of the run: **5.102 GiB** of 356.847 GiB. Reserve held back: **1.000
GiB**, declared in the report with its reason (*so a lane run that grows its dbpath mid-run cannot
fill the volume*) rather than left as an unnamed constant.

> ### WORKERS THAT FIT RIGHT NOW: **8** — disk allows 8, ports allow 50, the bound is disk.

**M2 needs five.** The fan-out the owner asked for at 14:30 fits on this machine as it stands, and
has fitted through every one of the three cycles that said it did not.

## Why the footprint is so much smaller than it looked

**`apps/api/node_modules` in every one of the five lane worktrees is a Windows junction to
`C:\dev\darify-platform\apps\api\node_modules`.** All five share one store. A sizing walk that
follows reparse points charges that store to every worker and inflates the per-worker number by
an order of magnitude; this one skips them, and arms C and D of the plant are the two halves of
that claim — 64 MiB behind a junction is **not** charged, the same 64 MiB in a real directory
**is**.

**That is worth a second look for a different reason.** One `node_modules` shared by five parallel
lane workers is a shared mutable resource across workers — the same fault class as `one mongod per
agent` and Q5's `one worktree per worker`. It is not a disk problem. It is named here so it is not
discovered during a five-lane run.

## The 25 GiB nobody is using

The scan found **99 mongod dbpaths** on this machine holding **25.433 GiB**.

- **3 are in use** — the live session's `27195`, `27212`, `27213`, read out of the process table's
  `--dbpath` arguments, not guessed from directory names.
- **96 are not**, holding **24.754 GiB**.

Free disk plus that reclaim would put the worker count at **50, and the bound would move from disk
to ports.**

**Nothing was deleted.** `reclaimableBytes` is reported and is never credited to `workersThatFit`
— prove arm 8 exists to hold that line, and prove arms 9 and 10 hold the other half: a dbpath with
a live mongod on it is not reclaimable at any price, and a dbpath whose liveness **could not be
established** is not counted either. Deleting 96 directories is not undoable, so it is the owner's,
and it is written up as decision E below.

---

## How the numbers are proved

**`--prove`: 18 synthetic fact-sets through the same `judge()` the real run uses. 18 of 18 as
wanted, exit 0** (`prove.json`). The arms that matter:

- a term that was never measured is `CANNOT_ANSWER` **exit 2, never a count**;
- a **zero footprint** is `CANNOT_ANSWER`, not an unbounded worker count;
- a term with **no source path** is refused — a size with no provenance is a typed number;
- **one term named twice** is refused, because it would double the footprint;
- **unprobed ports** are refused — an unknown port count is not "plenty";
- an **undeclared reserve** is refused, which is Q1's rule applied to this script's own constant:
  *a budget nobody chose is not a budget*;
- `--require-workers` unmet **exits 1 while the verdict stays `PASS`** — two separate fields, the
  same verdict/`m2Done` split the 00:18 coverage table used.

**`--plant`: the real process, nine arms, five invariants. 9 of 9 and 5 of 5, exit 0**
(`plant.json`).

02:18 cost a cycle to the lesson that **a gate proved only through its pure judge is proved only
where it is pure** — the fault that went green from one directory down lived in `collect()`,
outside every prove arm. So this plant **never imports `judge()`** (an invariant asserts it).
It spawns the real process against scratch directories whose bytes it controls and reads the exit
code the OS returned plus every number **by field name** out of the JSON the process wrote; an arm
whose report is missing **fails**.

| arm | what it plants | result |
|---|---|---|
| A | 64 + 32 + 16 MiB really on disk | every term equals the bytes, and the count is that division |
| **B** | **+64 MiB written into the worktree** | **`perWorkerBytes` moved by exactly 67,108,864; workers 27 → 18** |
| C | 64 MiB behind a junction | **not** charged; `reparsePointsSkipped` 1 |
| D | the same 64 MiB in a real directory | **is** charged — the negative control for C |
| E | a dbpath that is not there | exit 2, `workersThatFit` **null** |
| F | four empty resources | exit 2, not an unbounded count |
| G | `--require-workers=100000` | exit **1** while the verdict is still `PASS` |
| H | 184,549,376 bytes written | free disk moved by **184,549,376** — the volume, not a constant |
| **I** | **the real 99-dbpath scan** | **3 of 3 live dbpaths found and all marked `listening`, and excluded from the 24.754 GiB** |

Invariants held: every arm's report exists · the tool was spawned, never imported · the plant does
not import `judge()` · **the tool's source hash is `996b3a42` before and after**, checked with
`git hash-object` and not from a timestamp · the scratch root was removed.

---

## A second correction, and it is to the 02:18 page

That page listed as undone: *"the other four lanes' runners are not wired — step 2 is eleven lines
and one header change per runner."* **Read off the branches, that is not what is there:**

| lane branch | its own runner | its own comparator runner |
|---|---|---|
| `m2-core-admin` | `run-core-admin.sh` | **none** |
| `m2-accounting` | `run-accounting.sh` | `run-comparator-accounting.sh` |
| `m2-financial-admin` | **none** | **none** |
| `m2-financial-manager` | **none** | **none** |
| `m2-core-manager` | `run-core-manager.sh` (also on `main`) | `run-comparator-core-manager.sh` (also on `main`) |

**There is exactly one more comparator runner in existence to wire, and two lanes have no runner of
their own at all** — they published a claim without leaving a script that reproduces it. For those
two, "wire the runner" is not eleven lines; **there is nothing to wire, and that is the better
explanation for the missing reports than anything about `.m2out`.**

Read from git (`git ls-tree -r --full-tree <branch>`). **None of the four worktrees was entered**;
the branches are local and checked out by the live session, so nothing was committed to them.

---

## What this run did not do

- **No lane was run and no report was re-taken.** This cycle used no mongod, no Postgres database
  and no port, and did not enter any of the five `m2-*` worktrees. Directory sizes were read
  read-only; nothing in them was written.
- **Nothing was deleted.** The 24.754 GiB is a measurement, not an action.
- The worker count is a **disk and port** measurement, as the brief framed it. It is not a claim
  about CPU or memory: the box ran 20 shards of other work this evening and that cost is not in
  this number.
- The five lane worktrees were taken as near-identical checkouts of one tree and `m2-core-manager`
  measured as representative. The dbpath and outdir terms are the **largest observed**, not the
  average.
