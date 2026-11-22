# B, R and O/P's API half are uncommitted work on another branch

**Date:** 21 November 2026. **Found while** carrying out the owner's order of 19 Nov 06:30 ruling 1:
*"explain U first, then run the full gate on the API stack, then land what it clears: B, R, O/P's API
half, in that order."* U is explained and the gate is green. **The third step cannot be taken as
written, and this is why.** Nothing has been landed, committed or moved.

---

## The answer in one paragraph

**All three items exist, and none of them is committed anywhere.** They are ~2,500 lines of
uncommitted working-tree changes in `C:/dev/sukaan-wt/b15-int`, a worktree checked out on
`spike/b19-int` - 39 files modified (1,841 insertions, 620 deletions) and 13 new files. The gate that
just went green ran on `spike/b23-excel`, which contains **none** of it. So "land what it clears" has
nothing to land: what the gate cleared is item Z and the owner-password ruling, which is not what the
order names.

## What is actually there, item by item

| item | the queue says | what is on disk |
|---|---|---|
| **B** the reservation link | "land with the three answers" | `src/services/messaging/log-redaction.ts` + its test (NEW), `reservation-link.service.ts`, `reservation-link-delivery.ts`, `reservation.service.ts`, `logged-send.ts`, `sms-outbound.service.ts` modified, `reservation-link-log.test.ts` (NEW). **Uncommitted.** |
| **R** the building's owner | "FIT TO LAND - PM and sales end to end, reviewed twice; waiting on a gate run" | `src/areas/core/building-owner.ts`, `.service.ts`, `.validation.ts` and four test files (NEW), `pm/building-owner-single-writer.test.ts` (NEW), `routes/admin/building/pm-building-owner.test.ts` (NEW), and `building-attachment.*` modified across **both** `areas/pm` and `areas/sales`. **Uncommitted.** |
| **O/P** the API half | "WEB LANDED `46600fe`; the API half waits for the gate" | `src/utils/pdf-settings-colour-boundary.test.ts` (NEW), `company-theme-audit.test.ts` (NEW), `pdf-settings.ts`, `CompanyProfileController.ts`, `PdfSettingsController.ts` modified, and **`src/controller/settings/ThemeColors.Controller.ts` DELETED**. **Uncommitted.** |

The files say so themselves, which is how they were identified rather than guessed at:

- `building-owner.ts`: *"the building's owner: the shared rules (the owner's ruling of 18 November
  2026, 21:10 section 5; `docs/plans/BUILDINGS-AND-OWNERS.md` section 10)"* - R's own reference, the
  one the queue says is "not re-litigated".
- `log-redaction.ts`: *"WHAT A MESSAGE LOG KEEPS OF A SECRET: A MARKER (the owner, 18 November 2026,
  20:15 section 2.1). Nobody needs to read a one-time URL back out of a log."* - B's answer 1,
  "redact the body", verbatim.

Modified 18 and 19 November. This is recent work, not an abandoned experiment.

## A correction to the numbers I have been reporting

`TO-OWNER.md` has said **"`spike/b23-excel`, 259 commits ahead of `phase-0/boundaries` @ `fcf7f55`"**.
That was measured against the **stale local ref**. The local `phase-0/boundaries` branch sits **245
commits behind `origin/phase-0/boundaries`** (`fcf7f55` against `f596ce6`), and its worktree
`C:/dev/sukaan-wt/b11-s4` has forty uncommitted and staged entries of its own.

**Measured against the real landing target:** `spike/b23-excel` is **15 commits ahead of
`origin/phase-0/boundaries`**, and that target is a direct ancestor, so it would fast-forward. Not
259. The report overstated the unlanded work by about seventeen times, in my own words, for days.

The web figure has the same fault: TO-OWNER said `spike/b21-ui` is 115 ahead of `phase-0/screens`;
measured against the ref the worktree actually tracks it is **87**.

## Why this stops the work rather than being fixed quietly

Four things would have to happen before any of the three could land, and not one of them is a step
the order anticipated:

1. **Somebody's uncommitted work would have to be committed.** It is not mine. Committing ~2,500
   lines written in another worktree and putting my name on the commit is not a mechanical step, and
   landing it on the shared `phase-0/boundaries` is outward-facing and not cleanly undone.
2. **The gate would have to run again, on `spike/b19-int`.** The green run above cleared the
   `spike/b23-excel` tree. A gate clears the tree it ran on; these three items were not in it. That
   is another full run, measured at about forty-five minutes plus the sharded suite.
3. **O/P's half DELETES a file** (`ThemeColors.Controller.ts`). By item W's own ruling - the diff
   guard cannot be told about a deletion, and the fix is the declared `deleted` list - that landing
   plausibly needs W's guard change to go first. W was authorised at 06:30 and has not been built.
4. **V and X are queued ahead of this code, not behind it.** The new
   `pdf-settings-colour-boundary.test.ts` is V's ruling (the API refuses an unreadable pair at the
   boundary) and the deleted controller is X's (two doors to a colour nobody measured, closed to one
   validator). Both are "next" in the queue. So this uncommitted work has partly built two items the
   queue still lists as upcoming, and whether it matches the rulings AS GIVEN has not been checked.

PROTOCOL is explicit about what this is: **"a ruling whose condition turns out false is a decision
waiting, not a footnote."** The condition of ruling 1 step 3 - that B, R and O/P are committed work a
gate run can clear - is false. So it goes to the owner as a decision, with the costs measured where
they could be measured and named as unmeasured where they could not.

## What was NOT done, deliberately

- **Nothing was committed, stashed, moved or landed.** The uncommitted work in `b15-int` and
  `b13-land-web` is exactly as it was found; the only thing done to those worktrees was
  `git status` and `git diff --stat`, and reading three file headers.
- **No branch was pushed.** `phase-0/boundaries` is untouched.
- **The stale local `phase-0/boundaries` was not "fixed".** It has forty uncommitted entries of its
  own, and resetting a branch somebody may be mid-way through is not a tidy-up.

---

## RESOLVED, 21 November 2026, on the owner's word

He answered decision 1 with option **(a)**: *"commit it in three commits and run the gate there"*.

It became **five** commits on `spike/b19-int`, because the tree held four items' work plus a formatter
run - `9549a89` (prisma format, no item), `4087f9d` (B), `8190022` (R), `84ccf20` (O/P), `19124bb`
(C's leftover). Every one of the 52 files in the result is identical to what was found, the commits
touch exactly those 52 and nothing else, and the worktree is clean. Method, proof and the two traps
that nearly made the split wrong without saying so:
`docs/findings/splitting-four-items-out-of-one-dirty-worktree.md`.

**The gate then had to be put there.** `spike/b19-int` carried no gate at all - its `npm test` was
still the plain `vitest run` that item U made unanswerable. `ae2ad5a` was cherry-picked onto it as
`fd21032`; that commit is tooling only, four files, no `src/`. **The 99-plant sheet-engine gate cannot
run on this branch**: the sheet engine does not exist here (zero matching paths), so it is item Z's
gate and not part of this tree's verdict.

**Still true, and not fixed by committing:** the queue records R as "reviewed twice". An uncommitted
diff could not show that, and a committed one cannot either. I have not re-reviewed the code, and
nothing here is my own work reviewed by me.

**LANDED, 22 November 2026, on the owner's word *"land the whole branch"*.** All three are on
`origin/phase-0/boundaries`: `f596ce6..fd21032`, a fast-forward of all 16 commits. B is `4087f9d`, R is
`8190022`, O/P is `84ccf20`, in his order. The target's tree is the same object as the gated tree
(`871be50e`), so the green applies to it unchanged. Two things this file raised are still open: the 30
mongo suites skipped, four of them here, so B's redaction and R's single-writer behaviour are landed
proved by their non-mongo tests only; and **"reviewed twice" is still shown by nothing** - no diff can
show it, and landing it did not change that.

---

## THE WEB HALVES ARE COMMITTED TOO, 22 November 2026, evening

On the owner's word *"commit the web half too"*. This file's original complaint was that B, R and
O/P existed only as working-tree changes in two worktrees and no gate had seen them. That is now
false in both repositories.

**Three commits on `spike/b21-ui`** (`C:/dev/sukaan-wt/b13-land-web`), author-only, zero attribution
lines: **`1e388c7`** R's web half, 8 files, 506 insertions; **`16388bb`** B's web half, 1 file, the
owner's answer 2 in the paragraph the previous author had left empty for it; **`94cbed3`** mine, two
comments corrected, kept as its own commit so the inherited work is in the history as written.

**The gates, this time run before the commits rather than after:** the diff guard says `diff-guard:
OK` against `origin/phase-0/screens` @ `980bfa1`, with the colour-layer self-test at 30/30 and nothing
refused; the suite is 125/125 over 46 suites with `success: true` from the JSON reporter **and** exit 0
from the process, which is the two-channel rule this project uses. `lib/building-owner.test.ts` is new,
so it was proved both ways before it was trusted: forcing `ownerGiven` true and flipping
`OWNER_ON_FORM.assoc` on each turn the suite red, and the file restores to blob `c8b21ca`.

**Why the split was easy here and hard there, stated so the difference is not read as luck.** On the
API side two files carried hunks from more than one item, hunks were numbered against `HEAD`, and the
first commit shifted every later number - which is how B's commit swallowed R's and C's schema
changes on the first attempt. On the web side **B and R are file-disjoint**: B is one file,
`app/reservation-link/[token]/page.tsx`, and R is the other eight. Whole files were staged, so that
class of error had no way in. It was verified regardless, by blob hash: a manifest of all 13 entries
taken before the first commit, compared with `HEAD` after the last. Eleven match byte for byte, and
the two that differ are exactly the two files `94cbed3` touches.

**A correction this file owes its own earlier count.** "13 uncommitted entries" was wrong by four.
`PersonSelect.tsx`, `businesses-parts.tsx`, `businesses-types.ts` and `buildings/new/page.tsx` are
byte-identical to `HEAD` - `git hash-object` on each returns the `HEAD` blob - and were line-ending
noise held open by stale stat info under `core.autocrlf`. **The real figure was 9 files.** This is the
same family as the `git status` entry already recorded, from the other side: there it reported clean
while the bytes differed; here it reported modified while they did not.

**Two things are still open, and committing has closed neither.** The 30 mongo suites still skip, so
B's redaction and R's single-writer behaviour remain proved by their non-mongo tests only. And
**"reviewed twice" is still shown by nothing** - no diff can show it, landing did not change that, and
neither did this.

**One thing is new.** `spike/b21-ui` has **no upstream and does not exist on `origin`**. By this
project's rule web work lands by staying on its work branch, so these commits are the landing and B is
no longer half-landed - but ninety commits of web work now sit on a single disk. Pushing it would
create a remote branch that was not there before, so it is the owner's to authorise.
