# To the owner

Everything before 19 November is in `TO-OWNER-ARCHIVE.md` (your 06:40 note: this file had reached
115KB, which is too big to read and too big for an agent to load). Nothing awaiting your decision was
archived.

---

## 20 Nov — item Z: tickets 01, 02 and 03 are built

On `spike/b23-excel`, pushed, **not landed**: `482b3bf`, `1ac5f97`, `14b86d6`. Built off
`origin/phase-0/boundaries` in a clean worktree, so none of it is entangled with B, R or O/P.

**What works end to end, through the real router:** download a buildings template; export the
buildings a screen is showing, filtered as the screen filters; upload a filled-in file and get a
report before anything is written; press the button and they exist; or get your own file back with a
Reason column and nothing created. One column declaration drives the template, the export and the
validator, so a column cannot be offered and then rejected.

**Your two rulings are mechanisms, not intentions.** Create-only matches on the building name as a
person compares names, and a clash names the building it clashed with. A partly-bad file creates
nothing — and the whole file is created in one transaction, so even a failure no validation could see
rolls back the rest.

**The import now goes through the form's own code.** There was no building service to go through:
`createBuilding` did the whole job inline, which is exactly how the tenant import ended up writing to
the database in a loop beside the form. The rules and the form's field mapping moved into core, the
form calls them, and every imported row is parsed by `buildingCreateSchema` — the form's own schema.
A rule added to the form is added to the import in the same breath.

**No money comes in.** No import column is money, and a second test reads column *names*, so an
unmarked "Monthly rent" is caught too. The plan's building allowance is asked once for the whole file
and **fails closed**: unwired, imports refuse rather than quietly ignoring a paid limit.

**Who imported what** is recorded for the first time — none of the three imports you already have is
attributable to anybody.

---

## The gate, honestly

| step | verdict |
|---|---|
| tsc (all four projects) | **OK** |
| business-day | **OK** |
| architecture (201 tests) | **OK** |
| 22 planted defects | **22 of 22 caught**, baseline green first, every file restored byte-identical |
| full suite | **0 test failures** — and **exit 1** |

**That last line needs your word.** The suite reports 273 files passed and nothing failed, then exits
1 on `[vitest-worker]: Timeout calling "onTaskUpdate"` — vitest's own worker reporting channel timing
out under load, inside `node_modules`. I did not assume it was mine: I ran the same suite on
`f596ce6`, with none of my code present, and it exits 1 with the identical error. **It is
pre-existing on this machine.**

By your ruling the reporter and the exit code must agree, and a disagreement is a failure under both
readings — so I am not calling the suite green. The likely fix is lowering vitest's parallelism, and
that is gate tooling, which is yours.

---

## Needs your word

1. **The suite's exit code**, above. May I change vitest's parallelism to stop the worker timeout?
2. **The rent ledger import** (asked 19 Nov, still open). Money arrives by spreadsheet today:
   `ImportRentLedgerButton` reads a sheet and pre-fills the bulk-record payment screen. A human still
   presses Record. Leave it, remove it, or keep it as pre-fill only?
3. **The web half of 01–03 is not built.** There is no screen: everything above is reachable only by
   the API. Tickets 01 and 03 do say "from the Buildings screen", so this is genuinely unmet, not
   descoped by me. Its own ticket, or part of 04?

---

## Reviewed by somebody who did not write it

Two independent reviews ran, one on standards and one on spec. They found nine real things, and the
three worst were sentences of mine that were not true:

- The architecture test's mapped-file floor said 512 against a real count of 521 — **the rule I wrote
  one commit earlier, broken by the next commit.** Its own words: "a floor that is not raised when
  the number rises is a floor that drifts down."
- A comment claimed the template route carried a Module gate. It does not.
- A comment cited a test file that was never written.

And two acceptance criteria I had reported as met: the row cap was not stated in the instructions
sheet, and there was no test asserting the service was the caller. Both are done now, the second as a
static ban that covers paths no spy would. All nine are fixed in `14b86d6`, with the detail in the
ticket files.

One more worth your eye: `ImportRun` wrote `byUserId: user?.id ?? ""`, and an empty string is not a
valid ObjectId — the write would have thrown and been swallowed by its own catch, leaving the
attribution row silently never written. That is the exact fault the row was added to fix, and no test
touched it. Three cases read it back now.

---

## Still blocked, unchanged

B, R and O/P's API half cannot land until the diff-guard self-protection proof can resolve
`typescript` in its throwaway worktree — not by a junction.

---

## Still open — your call, nothing is proceeding on these

1. **The granter's name on the allowance line.** Small, and it is your example that asks for it.
2. **May a unit in an association hold no share?** The request schema says zero is allowed; the
   service refuses it by the same `< 1`. The service wins, so the schema's sentence was false and I
   corrected it. Which one is right is a decision about other people's money.
3. **From the kept-part review, still unanswered:** a FIXED management fee scales to a third answer
   that is neither today's code nor ADR-046; and the supplier's share of a kept utility payment is
   still booked as our client's income.
4. **The durable version of the loop** — a real scheduled task that survives this session ending. Not
   built; it is the hour you told me not to spend.

---

## Provenance

Built by: the orchestrator (Claude Opus 5).
Reviewed by: two independent agents that had not seen the work — one on standards, one on spec.
Nothing landed on its own author's verdict; nothing landed at all, pending the suite's exit code.
