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

## 20 Nov - ticket 04: units, and the engine paid for itself

`3949b49`. **Units added a declaration, a source and an importer, and not one route.** That was the
bet ticket 01 made, and this is the first time it was tested: template, export, dry-run, import and
rejects all work for units because the key in the URL is a second entry in one registry.

**A unit names its building, and people type names.** "Baraka Apartments" resolves however it was
capitalised or spaced. A name that finds nothing gets the near matches - *There is no building called
"Barakah Apartments". Did you mean "Baraka Apartments"?* - and a name that finds two is **refused,
never guessed**, because picking one would attach units to the wrong building and nothing would look
wrong afterwards. Another company's building reads as **not found**, not as forbidden.

**Create-only is matched within the building**, not across the company: almost every building has a
unit 1, and matching company-wide would reject a migration on its second building.

**The units form is where "no money" bites hardest** - it accepts five rents and a service-charge
override. All six are excluded, and they are not even on the Unit any more (the rents live on pm's
RentalProfile). A rent column in somebody's own file is reported as ignored and no amount reaches a
record.

**One place where the sheet is stricter than the form, deliberately:** the form accepts a typed unit
type name, the sheet resolves against your catalogue or rejects the row. If a sheet can invent a
type, the catalogue stops meaning anything and nobody finds out until a report groups by it.

**One thing the units sheet does NOT carry, and it is a decision:** occupancy. It is derived from
leases by code that belongs to Property Management, which core may not read; the alternative was the
cached `Unit.status` column, which can disagree with what the screen derives. A column that sometimes
contradicts the screen is worse than one that is absent.

---

## 20 Nov - ticket 05a: tenants on the engine, and a ticket that had to split

`779a35a`. This is the one item Z was really about - the import that exists today reads the file in
the browser, validates it there, and commits whatever rows happened to work.

**The ticket said to delete that old import here. It cannot be done here.** The only caller of
`POST /tenants/import` is the dialog in the web app, so deleting the endpoint while that dialog ships
breaks the deployed product. So 05 splits: **05a is done** (tenants on the engine, additive), and
**05b** deletes the endpoint and the dialog together - which needs the web worktree, and that is
blocked on the same diff-guard proof as B, R and O/P. While the old path lives it goes through the
same service as the form and the new sheet, so a Tenant has one create path instead of two.

**The match rule you asked to be decided**, and the only one with two halves. With a phone: the row
clashes with whoever has that number. With no phone - and the sheets people bring often have names
and nothing else - it clashes only with an existing tenant who has the **same name and no phone**, a
record it cannot be told apart from. Matching a phoneless row on name alone would refuse two real
people who share a name, which here is an everyday name; not matching it at all would let one file
uploaded twice double everybody in it.

Phone numbers compare as digits only and deliberately no cleverer: a local `061...` and an
international `+25261...` stay two numbers. Under your whole-file rule a **false** match rejects the
entire upload with a reason its owner cannot act on, while a missed duplicate is one person to merge.

**Their old headings still work.** People have been uploading files against column names kept inside
a React component; an engine that rejected them would be a regression dressed as progress.

**And the engine would have stopped at ticket 04.** Tenant belongs to Property Management, and the
registry is platform's - which may read core and nothing else. So the composition root hands Module
sheets in now. Tickets 07 (plots) and 08 (the quota basis) depend on that same mechanism, which is
better found here than at 08.

---

## 20 Nov - ticket 07a: unit types. And item Z has run out of buildable work

`469c87e`. The catalogue the units sheet matches against - the sheet a company fills in first. A test
now drives both in order: import the types, then import units naming one of them, and the unit comes
out carrying the catalogue's own spelling.

**The service charge rate is excluded, and this is where that matters most:** it is the monthly Owner
Service Charge for every unit of the type. One cell, multiplied by every unit, every month. A file
that carries such a column has it ignored, and that is planted both ways.

### What is buildable is now finished. Everything left is blocked, and not on me:

| ticket | blocked on |
|---|---|
| **05b** delete the old tenant import | the **web worktree**, with B, R and O/P - the dialog that calls it ships today |
| **06** owners | **item R has not landed.** `PmBuildingOwner` does not exist on this branch, and the half-open interval and the NOT_ASKED origin are the whole ticket |
| **07b** plots | **there is no Plot model in the schema at all.** Not a sheet waiting on a gate: the record does not exist yet |
| **08** quota basis | **item C has not landed** (no quota basis in this schema), and it is the one I said I would bring to you before building rather than after |
| **09 to 12** the nine export writers | the **web worktree** |

So every remaining piece of item Z waits on one of three things: the diff-guard self-protection proof
(which blocks the web gate, and B, R and C landing), the Plot record not existing, or your word on
the quota basis.

**That makes the diff-guard proof the one thing standing in front of everything.** It is a
three-line change - the proof's throwaway worktree needs to resolve `typescript`, and not by a
junction - and it is the question at the top of this file.

---

## The gate, honestly

| step | verdict |
|---|---|
| tsc (all four projects) | **OK** |
| business-day | **OK** |
| architecture (201 tests) | **OK** |
| 46 planted defects | **46 of 46 caught**, baseline green first, every file restored byte-identical |
| full suite | **0 test failures** — and **exit 1** |

**That last line needs your word.** The suite reports every file passed and nothing failed, then exits
1 on `[vitest-worker]: Timeout calling "onTaskUpdate"` — vitest's own worker reporting channel timing
out under load, inside `node_modules`. I did not assume it was mine: I ran the same suite on
`f596ce6`, with none of my code present, and it exits 1 with the identical error. **It is
pre-existing on this machine.**

Two guards did break on this work, both as designed, and neither was weakened. A rule banning
`building!` anywhere under src (a Unit may have no Building, ADR-028) caught a local in a new test.
And a Property Management pin naming the known Unit creators broke when ticket 04's prefactor moved
unit creation into core; its real rule, that no file creates a Unit without its RentalProfile, held
throughout.

By your ruling the reporter and the exit code must agree, and a disagreement is a failure under both
readings — so I am not calling the suite green. The likely fix is lowering vitest's parallelism, and
that is gate tooling, which is yours.

---

## Needs your word

1. **The suite's exit code**, above. May I change vitest's parallelism to stop the worker timeout?
2. **The rent ledger import** (asked 19 Nov, still open). Money arrives by spreadsheet today:
   `ImportRentLedgerButton` reads a sheet and pre-fills the bulk-record payment screen. A human still
   presses Record. Leave it, remove it, or keep it as pre-fill only?
3. **The web half of 01–03 is not built.** There is no screen for any of 01 to 04: everything above is reachable only by
   the API. Tickets 01 and 03 do say "from the Buildings screen", so this is genuinely unmet, not
   descoped by me. Its own ticket, or part of 04?

---

## What is left of item Z

**05b** - deleting the old tenant import with the dialog that calls it - is blocked on the web gate,
with B, R and O/P.

Tickets 06 to 12: owners, unit types and plots,
the quota basis, then the three migration batches that retire the nine export writers and the
contract that drops both spreadsheet libraries from the web app.

Ticket 08, the quota basis, is the one that will trip the Module tripwire, and it is the one I will
bring to you **before** building rather than after: it is the divisor every share is computed from.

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
