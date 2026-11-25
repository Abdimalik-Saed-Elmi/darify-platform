# How many workers this machine holds — 2, and the constraint is RAM and cores, not disk

**25 November 2026.** The owner's M2 brief made this a measurement rather than a judgement:

> **"One mongod, one Postgres database and one named worktree per worker. That is what sets how many
> run at once — ports and disks, not thinking. MEASURE how many the machine holds and use that
> number."**

**The number is 2.** And the brief's own guess at which resource would bind — disks — is wrong here:
**disk would have allowed six to eight. RAM and cores bind at two.**

---

## The machine

| | measured |
|---|---|
| logical cores | **4** (2 physical) |
| RAM total / free | 15.9 GB / **2.1–2.8 GB** |
| free disk on C: | **9.9–10.4 GB** |

## What one worker costs

| | measured |
|---|---|
| a git worktree checkout | **199 MB** (4,213 tracked files) |
| `apps/api/node_modules` | **618 MB** |
| **disk per worker** | **~820 MB**, plus its mongod `--dbpath` |
| processes per worker | **5** — one mongod, two harness servers, one comparator, one shell |
| RAM per worker | **~1.0–1.3 GB** (harness servers ~250–400 MB each) |

## The arithmetic, per resource

- **Disk: not binding.** 9.9 GB free ÷ ~0.9 GB ≈ **6–8 workers.**
- **RAM: binding.** 2.8 GB free ÷ ~1.1 GB ≈ **2 workers.**
- **Cores: binding.** 2 workers is already **10 processes on 4 logical cores.**

**So: 2.** Not a cautious 2 — a measured one, and the two different limits agree.

## Why the RAM is not reclaimable, and what is holding it

`vmmem` holds **5.26 GB** — the WSL2 VM behind the Docker `postgres:16` container this session
started for M1a. Capping it in `.wslconfig` would reclaim roughly 3 GB and raise the number to
perhaps 4, **but it requires `wsl --shutdown`, which stops `sukaan-pg` — and that container holds
`sukaan_pg`, `sukaan_pg_ab`, `sukaan_ab_mongo` and `sukaan_m1b`, the proved state behind M1a, M1b
and M1c.** Not taken. Chrome holds 3.1 GB across 32 processes and VS Code 1.4 GB; both are the
owner's and not this session's to close.

**If the number needs to be higher, that is the lever**, and it is a decision about the owner's own
machine rather than something to do quietly mid-run.

## What this means for M2's shape, measured rather than assumed

`apps/api/scripts/m2/route-inventory.json`, taken from Express's own router stack at
`0a0ee64d`: **980 registrations — GET 452, POST 323, PUT 102, DELETE 76, PATCH 27. 452 reads across
100 groups**, 528 writes excluded.

**100 groups at 2 workers is 50 rounds**, and M1b's discipline for **three** tables took one worker a
full session. **So "unreached = 0 across all 452" is not reachable on this machine in one evening,
and saying so now is cheaper than discovering it at the end.**

**The reading taken:** start with the **65 read routes whose groups sit on the tables M1b already
migrated** (`company`, `building`, `unit`, plus owner), split across the two workers, and let the
comparator **measure** which routes need which further tables. That turns unknown work into a list,
which is what a later session can plan from. **A route left out of the inventory would be unreached
and invisible at once; a route in the inventory and not yet compared is merely unfinished, and
counted.**

## The one number to re-measure before trusting this again

**Free RAM.** It moved from 2.1 GB to 2.8 GB inside ten minutes, purely because this session's own
leaked harness servers were killed. **The ceiling is a function of what else is running, so it is
measured per run, not inherited from this file.**
