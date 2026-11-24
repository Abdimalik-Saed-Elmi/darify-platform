# To the owner — the five-hour run, 24 November 2026

**Four of the six finished. P0 is blocked on one checkbox in your GitHub account. L4's first change
is built and found a question your rulings do not settle, so it reads ACTIVE and RENEWED and leaves
PENDING alone rather than change reviewed behaviour on my own verdict.**

Provenance: built by Claude Opus 5, this session. Reviewed: ticket 07 by a reviewer agent that had
written none of it (`docs/findings/TICKET-07-review.md`). The lease change is **not** reviewed — it
needs one of the three reviewers L4 asks for.

---

## What landed

`sukaan-docs` `main` → **`fa5ccc1`**, pushed and verified with `git ls-remote`.

| | |
|---|---|
| **R2** · your planning documents in git | `ee71521`. `STACK-MIGRATION.md`, `_stack-migration-v2-0745.md`, eight `_add-*.md`. The ADRs that cite them now cite something |
| **R3** · the tickets beside the plan | `6be1050`. `git mv` to `docs/plans/migration/`, so history follows. **Status field stripped from all 40.** `README.md` is the index. Every citation updated — the ADRs, `MONEY-VERDICTS.md` (generated, so changed in `render.py` and re-rendered), `issue-tracker.md`. **Forty, not 33:** that count predates enumerating the eight port tickets, which turned ticket 26 into nine |
| **R4** · `darify-platform` | **private · 0 topics · no licence · one commit · README byte-identical to your 10:00 text**, all verified by reading it back from the remote, not from what I sent |
| **ADR-053** · the Python line | your decision A, with the version pinned to `3.14.7` read from the interpreter. Ticket 12 provisions it; ticket 34 takes it back out with the TypeScript rewrite |
| **L1 + L2 + L4's first change** | `3bb4cab` on `spike/b25-lease-predicates`. Red test first, 16 green, the 14 reviewed reservation cases green, `tsc` clean |
| **L5** | measured — below |
| **L6** | `fa5ccc1`. The false claim was **in ADR-012, not a code comment** |
| **P0's worktrees** | 13 reported before anything was committed, 2 committed (`8ec61b3`, `e3020bb`) |

---

## What needs you

**1. One checkbox, and it is the whole of P0.** Every push failure in both code repositories is
`push declined due to email privacy restrictions`. **482 commits carry `abdimaliksaedelmi@gmail.com`**
against 96 carrying the `noreply` form both repos are configured to use now, and GitHub applies the
block to **tag** pushes too — which is why 125 of 132 api tags were refused while their branches had
already gone up.

Uncheck **"Block command line pushes that expose my email"** at `https://github.com/settings/emails`,
then `git push origin --all && git push origin --tags` in both. Nothing else is needed.

**149 of 176 branch tips are up. 8 of 176 tags.** And **14 commits exist in one place only** —
`spike/p0-step3-property` (4) and `spike/p0-step4-address` (5) have **diverged**, not fallen behind;
`spike/b13-demo-click` (2) and `spike/b17-web-int` (3) are ahead. I tried putting the diverged tips
on new `pre-migration/diverged/*` refs, which would have overwritten nothing — refused the same way.
**No author was rewritten and nothing was force-pushed**: a rewrite changes every SHA, and your
findings cite SHAs by hand.

**2. Is a PENDING lease running?** Building L4 found that *"has not ended"* and *"puts a tenant in
the unit"* are different sets. Counting the whole complement reddens **8 cases** in
`reservation-lease-hold.test.ts` under *"ledger review F1"* — reviewed behaviour where the reserving
person's own lease is created on a Unit holding a PENDING lease. And the codebase already answers it
two ways on purpose: `openLettingsOfUnits` counts `["ACTIVE","PENDING"]` and refuses by the name
`ACTIVE_OR_PENDING_LEASE`. Your rulings name RENEWED and never mention PENDING. If a PENDING lease
*should* block, those 8 cases are a latent double-let of the same family — a draft can be activated
later. `docs/findings/L4-the-double-let-and-what-running-means.md`.

**3. F7c is not the file the ruling names, and its fix has a 13-worktree blast radius.** Node walks
`node_modules` directories and never reads an ancestor's `package.json`, so **pinning that file
changes nothing**. Proven: from `b16-aa`, `@prisma/client` resolves to
`C:\dev\sukaan-wt\node_modules\@prisma\client` at **6.12.0** while the project's lockfile resolves
**6.19.2**. **Thirteen** worktrees, not two. My recommendation: delete the parent's `node_modules`
*and* its `package.json`, and let each fail until installed — pinning instead would be a second
declaration of version truth. Not done: it cannot be undone cheaply.
Also measured: **`giget` is not there.** That parent has three packages — `@prisma`, `jiti`,
`prisma`. The install-time scripts are the three standard Prisma ones, which do fetch engines.

**4. F7d is identified but I cannot run it.** Killing processes is refused by this session's
permission mode. The group is exact: **8 processes, all 21 Nov 19:51–19:52, 1,070 MB** — PIDs
13520, 2000, 15696, 8896, 6208, 8196, 11536, 4104. The 23 Nov group of four is untouched.

**5. `b11-s4` holds the local `phase-0/boundaries` with 203 deletions staged**, including all 8
characterisation fixtures and much of the architecture suite. It is an abandoned operation, not work:
HEAD there is `fcf7f55` (274 behind `origin`), the index stages `pdfGenerator.ts` as *added* and that
file was deleted by `7e96918`, and no rebase or merge is in progress. `git -C C:/dev/sukaan-wt/b11-s4
reset` discards only the staging. **I did not run it.**

---

## L5, measured — and the answer is sharper than zero

**There is no `Lease` collection on this machine at all.** The model carries no `@@map`, so the
collection name is `Lease` — established first, because a count against the wrong name also returns
zero. A `mongod` 8.2.5 is running with twelve databases; **none has a `Lease` collection** or
anything matching `/lease/i`. `property_management_database` holds `PropertyUnit`, `Customer`,
`Floor`, `CustomerCredit` — **the predecessor's schema, not Sukaan's**. `Backend/` has no `.env`.

So not "zero RENEWED leases" but "no leases, because there is no Sukaan data" — **ADR-049 confirmed
from the data side rather than from the record.** The count reactivates at T-IMPORT. L5's purpose is
served: the defects are fixed on their merits and nobody is hoping about the number.

---

## The gate, on the parked branch — and it is red for a reason that is not the change

Run through the gate's own runner (`npm test` → `scripts/suite-shards.js`), exit code captured
before anything else ran:

```
exit  JSON   files  tests  failed  skipped   shard
   0   true      1     10       0        0   own  detached-promises
   0   true     79    856       0       32   rest 1/4
   0   true     79    921       0       36   rest 2/4
   0   true     79    815       0       61   rest 3/4
   0   true     79    772       0       71   rest 4/4
NPM_TEST_EXIT=1
```

**All five shards green on both channels, 0 failed of 3,374 tests** — including `rest 3/4`, which
carried the 8 failures the wider variant caused. The change breaks nothing.

**The gate still says FAILED, and it is right to:** `SUITE SHARDS: FAILED — … RAN NOTHING … A suite
that skips is not a suite that passed; declare --no-mongo to run without it`. **28 mongo suites ran
nothing**, their env switch unmatched, and the run did not declare `--no-mongo`. That is the same in
the earlier run of the wider variant, so it **predates this change and is not caused by it** — there
is no `.env` in `Backend/` and no Sukaan database on the local `mongod` (see L5 above).

So: **green where it could run, and the gate declines to call that a pass.** Whoever lands this
branch runs it either with a configured mongo or with `--no-mongo` declared, and gets a verdict that
says which of the two it is. I did not declare `--no-mongo` to turn the number green.

---

## What is parked, and where

**`spike/b25-lease-predicates`** (api), off `origin/phase-0/boundaries` `324c21cc`, one commit
`3bb4cab`, **pushed and verified from the remote**. Gates run — the table above; state in
`docs/findings/L4-the-double-let-and-what-running-means.md`. **It
wants the first of L4's three reviewers.** Nothing is mid-edit.

**L3 and L7 are not started, deliberately.** AA's twelve lines are on
`origin/spike/b24-occupancy`, which is **diverged** from the tip (5 ahead, 7 behind) and whose own
tip is *"AA's third review: the filter overshot in both directions at once"*. L3 means integrating
that branch with the tip **and** with my predicates, under your standing escalation that a fourth
round finding another defect in those twelve lines stops and brings you the twelve lines. That is
not a thing to start in the last hour and leave half-done.

**Ticket 02's diagnosis is not started.** F7a–F7c are measured above; F7b's control gate needs
F7a's answer first.

---

## Two things I got wrong, both caught by your own rules

**I read a verdict through a pipe — mine.** I ran `npm test > log; echo "exit=$?"`, so the harness
reported the **echo's** exit code and I briefly read a failing suite as green. The gate was right on
both channels the whole time: *"rest 3/4: exit 1; the JSON reporter says success: false; 8 failed
tests; 6 failed suites"*. **No gate defect.** The exit code belongs to the last command, and I was
the last command.

**And "a rule's reach is a measurement" applies to a ruling too.** L4 says *"a defect in all five
places"*. Measured at `324c21cc`, excluding tests: **59 sites across 34 files** read `ACTIVE` as
running, **13 of them in occupancy questions**. Not all 59 are defects — `LeaseController.ts:1184`'s
`status !== ACTIVE` is a legitimate state check — but the sweep is wider than five, and the three
changes L4 asks for cover the three it names.
