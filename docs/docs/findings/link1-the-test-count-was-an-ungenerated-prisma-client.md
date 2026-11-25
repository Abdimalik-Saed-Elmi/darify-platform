# Link 1 — the 2,433 test count, answered in minutes rather than the boxed hour

**Date:** 24 November 2026, 19:3x. **Item:** the chain's link 1 (ticket 02), second half — the owner's
18:45 note: *"The test count, boxed. 2,433 against a 3,374 baseline. Chasing it is link 1's work, not
an environment excuse — but box it at ONE HOUR."*

**Status: resolved, by measurement, and it was neither a mass of missing tests nor an environment
excuse. It was an ungenerated Prisma client in a fresh worktree, and it had already been fixed eleven
minutes before the owner wrote the note.**

---

## The answer in one paragraph

The 18:35 whole-suite run in `C:\dev\sukaan-wt\b26-gate` was made **before `prisma generate` had ever
run in that worktree**, which was created at 18:20. Every suite that imports `@prisma/client` threw on
import, so those files collected few or no cases and the ones that did collect failed. The count fell
to 2,433 because **tests that never collected cannot be counted**, and 808 tests failed because the
enums and the datamodel they read were `undefined`. The client was generated at **18:37**; the next
run of the same gate on the same 316 files, at 18:41–18:46, reported **3,361 tests, 0 failed, every
shard exit 0 with `success: true`.** The owner was reading the first run's number at 18:45 while the
second run was still in flight.

## The two runs, side by side

Both on `spike/b26-gate-says-which` `a3f4b44`, both 316 files, neither declaring `--no-mongo`.

| run | ended | tests | failed | shards exit 0 | JSON `success` |
|---|---|---|---|---|---|
| A | 18:36 | **2,433** | **808** | 1 of 5 | false on 4 of 5 |
| B | 18:46 | **3,361** | **0** | **5 of 5** | **true on 5 of 5** |

Run A's own words, read out of the log rather than remembered:

```
Error: @prisma/client did not initialize yet. Please run "prisma generate" and try to import it again.
```

and the failures it caused, counted from the log by message:

| count | message |
|---|---|
| 264 | `TypeError: Cannot read properties of undefined (reading 'datamodel')` |
| 25 | `… (reading 'OWNER_CHARGE')` |
| 21 | `TypeError: Cannot convert undefined or null to object` |
| 20 | `… (reading 'RENT_INCOME')` |
| 20 | `… (reading 'PENDING')` |
| 15 | `… (reading 'ACTIVE')` |
| 10 | `… (reading 'GLOBAL_ADMIN')` |
| 7 | `… (reading 'CANCELLED')` |

`datamodel` is `Prisma.dmmf.datamodel`, and the rest are the enum members. Every one of them is a
thing the generated client supplies and nothing else does.

## Proved from the present state, not from the timestamp alone

`node_modules/.prisma/client` carries an mtime of 18:37, which on its own proves nothing — an mtime
moves without content changing. So the claim is measured directly, now, in that worktree:

```
Prisma.dmmf.datamodel present: true | models: 146 | enums: 81
enum LeaseStatus.ACTIVE = ACTIVE
```

**146 models and 81 enums** — the same two numbers the chain's link 5 is to translate — are present
where run A found `undefined`. That is the fault and its repair in the same two lines.

## The residual 13 tests, and where they are

3,361 is not 3,374, and the difference is **not** missing tests either. The 3,374 baseline was
measured on `spike/b25-lease-predicates` `3bb4cab`; this branch is off `origin/phase-0/boundaries`
`324c21cc`, which `b25` is one commit ahead of. The file lists differ by exactly one file:

```
> src/services/lease-running-statuses.test.ts
```

which is `b25`'s own new test file — 317 files on the baseline, 316 here. It declares 14 `it(`/`test(`
cases by count of declarations, so the arithmetic closes to within one case of the baseline
(3,361 + 14 = 3,375 against 3,374); the residual one is a declaration count rather than an expanded
case count, and it is not worth a run to resolve. **The honest statement is: one test file, worth
about 13–14 cases, is on the baseline branch and not on this one, and nothing else is absent.**

## What this costs the oracle's carry-across, which is why the owner asked

Nothing, and the number to carry is the higher one. The owner's fallback — *"carry the oracle across
against the LOWER verified count"* — is not needed, because the lower count was never a property of
the suite. **The verified count on this branch is 3,361 tests over 316 files, 0 failed, five shards
green on both channels.** Link 3's "same verdict in the monorepo" is measured against that.

## The lesson, and it is a gate lesson rather than a Prisma one

A fresh worktree is not a built worktree, and **this suite's failure mode when its client is missing
looks exactly like a codebase that has broken in 808 places.** A reader who saw run A without run A's
first error line would have spent the boxed hour inside the lease and books code. What found it in
minutes was reading the log's own error text and counting the messages — the run had said what was
wrong 400 times and the summary table had no column for it.

**Worth considering for the monorepo (link 3/4):** the gate could refuse to run at all when
`Prisma.dmmf` is absent, and say so, rather than producing a 2,433-test verdict that invites a
hunt. In CI a missing `prisma generate` is one forgotten step away, and a gate that reports a
plausible-looking mass failure instead of naming the missing step is the same family of defect as
the exit code that disagreed with the reporter: **the fault was always legible, and the verdict
was not where anybody read it.**
