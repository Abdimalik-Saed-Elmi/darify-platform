# 06 — Owners

**What to build:** Owners import and export, including the building-owner relationship with its
half-open date interval — so a migration can say "this person has owned Block B since March" and
can also say nothing at all, which is the common case and must stay distinguishable from "nobody
owns it".

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Match rule: id number within the company, falling back to a rule the ticket states when there
      is no id number.
- [ ] A sheet with no owner stated leaves the origin not-asked. A blank must not import as
      "recorded, and the answer was nobody".
- [ ] Overlapping intervals for one building are rejected with the clash named, not stored.
- [ ] The commit goes through the owner service; the interval invariants stay the schema's, not the
      importer's.

---

## Built, 20 November - and it was not blocked after all.

**I told you this one was blocked on item R, and it was not.** The ticket was written against
`PmBuildingOwner` - a BUILDING owner with a half-open interval - and that model does not exist on
this branch, which is what I checked. What I did not check is whether the thing the ticket is
actually about exists under another name. It does: `Ownership`, the owner of a UNIT, with
`startDate` and a nullable `endDate` - the same half-open interval one level down, and the record
every owner-money reader in pm is keyed on. I read the ticket and reported on the ticket's words
instead of reading the schema. The lesson is the cheap one: a blocker is a fact about the code, so
it is checked against the code.

**What is built: the unit owners sheet.** One row per UNIT, with its current owner filled in or
blank. Export the units with nobody against them, type an email and a date beside the ones you know,
upload the same file back. A row nobody touched names no owner and is LEFT ALONE - not created, and
not a rejection - so the file does not have to be cut down to the rows you filled in first. Under
the whole-file ruling that is the difference between this working and not, and it is driven end to
end through the real routes in one test.

**It is pm's sheet, although Ownership is a core model**, and the reason is a threshold I did not
want to spend. The sheet matches an owner by the email on their LOGIN, and User is platform's: core
may not read platform, and the one core file that does - the buyer's-login check in
`ownership.service.ts` - is held in `known-code-violations.ts` with the threshold written as
"exactly one new core -> platform model entry". Adding a second would have spent that on a
spreadsheet. pm may read core and platform, and the write still goes through core's single Ownership
writer.

### The four refusals, which are most of the work

1. **A unit that already has an owner is refused, and the recorded owner is NAMED.** Left to itself
   `openOwnership` would end that ownership at the row's start date, close its Management Mandate and
   freeze the fee terms on it (ADR-025) - a change of owner, by spreadsheet, with money
   consequences. The form will not do it without a tick: `ownerBulkAssignSchema.confirmReassign` is
   "must be true to take Units away from their current Owner". A file has no box to tick.
2. **An earlier owner whose time reaches past the date is refused with the clash named.** Two
   ownerships may not cover one day; the intervals are half-open, [start, end), which is the shape
   `transferOwnership` already enforces and ADR-046 attribution reads. A new owner from the very day
   the last one ended is fine; a day earlier is not. Both directions are tested.
3. **An owner who is not on the system is refused** - see the question below - and an email that
   belongs to somebody in the company with a different role SAYS SO rather than "no such owner",
   which would send a person hunting for a record in front of them. Promoting that login instead
   would change what somebody can sign in as, by spreadsheet.
4. **Half-filled is a mistake, not an instruction.** A date without an owner, or an owner without a
   date, is refused: the date decides which rent periods the owner was the owner for, so it is never
   invented.

### Where the ticket's acceptance criteria stand

| criterion | |
|---|---|
| match rule on an id number, falling back to a stated rule | **changed, deliberately.** The match key is the UNIT, not the owner, because the sheet does not create owners at all. The owner is matched by the email on their login. |
| a blank must not import as "recorded, and the answer was nobody" | **honoured exactly.** A blank owner leaves the row alone and writes nothing - no Ownership, and no Mandate. "Nobody is recorded" stays what it was. |
| overlapping intervals rejected with the clash named | **honoured**, per unit rather than per building, which is where the interval lives here. |
| the commit goes through the owner service; the invariants stay the schema's | **honoured.** It goes through `createOwnershipRecord` - the path the assignment form takes - which calls core's `openOwnership`, the only code allowed to write an Ownership (pinned by `ownership-single-writer.test.ts`). The Unit History, the Mandate observer and the Occupancy cache all happen because this import did not try to do them itself. |

### What it will NOT do, and the one question that is yours

**It never ends an ownership.** "Owned until" is shown on the way out and never read on the way in. A
sale is `transferOwnership`, which checks the seller, each buyer's login, the shares and the dates
and refuses nine ways. A spreadsheet must not be a second door to that.

**It never records joint owners.** ADR-042 needs a unit's shares to sum to exactly 10000 basis
points and ADR-004 as amended needs a largest-remainder split of whole parts with a designated
residual holder on every row of the set. Two cells cannot carry that. The sheet records the whole
unit; the export shows a joint unit as one row per owner with its own Share, so a round trip tells
you the truth about one.

**It never creates an owner login - and that is the question at the top of TO-OWNER.md.**

### The gate

**13 defects planted for this ticket, 13 caught. 59 of 59 across the engine.** And one real defect
found in my own work on the way: `scripts/sheet-engine-plants.py`, the runner I said the next ticket
would inherit, **did not parse** - a multi-line string broke when I copied it out of the scratchpad,
so the committed runner was a syntax error that nobody had run. Repaired in this commit, and the
whole set re-run from it.

---

## Built, 20 November - the second half, after two reviews took the first apart.

**The owners sheet.** The people. The unit owners sheet refuses a row naming somebody who is not on
the system; this is the sheet that puts them there. Upload the owners, then upload the unit owners -
the same relationship unit types have with units, and a route test drives both in order.

**I said this half could not be built, and the reason I gave was false.** The first commit argued
that a spreadsheet must not create an owner login because `User.password` is required,
`User.email` is unique platform-wide, and no password route works for somebody who cannot already
sign in - so a login nobody can use would be irreversible. A review checked the third claim. Phase 6
had built the way out five days earlier: `POST /global/user/invite/:id`, the PUBLIC
`GET`/`POST /auth/invitation/:token[/accept]`, and `unguessablePassword()`, whose own comment reads
"a password nobody is ever told, for a login created by onboarding ... the only way in is the
invitation". **That is twice in one ticket that I asserted a blocker without reading the code for
it** - item R first, then this.

**There is no Password column and never will be.** A password in a spreadsheet is a password in
somebody's Downloads folder, in the email the file travelled in, and in every copy of that file for
good. An imported owner gets `unguessablePassword()` - called once per row, so one recovered
plaintext could never open a second account - and sets their own through the invitation. A file that
arrives with a Password heading has it reported as ignored and never read; that is planted both
ways, and so is the hash never reaching the export.

**One place creates an owner login now.** `createOwner` and `bootstrapOwnerForUnit` each had their
own copy of "create the login, sync the Person", and the import would have been the third. Both go
through `owner-create.service.ts`, and a static scan fails the build if a fourth appears. Exactly
two files may: this service, and `platform/owner-login/owner-login.service.ts` - because this branch
has TWO directions for making an owner. Login-first, which is what the owners screen does and
therefore what this sheet does; and Person-first (brief 15 B), "give an owner login to a Person who
already exists". ADR-026 makes Person the identity record, so the second is the direction that
should win - but the screen has to move before the sheet does, and that is not this ticket. Recorded
in the test rather than quietly picked.

**This sheet takes 250 rows, not 2000.** One bcrypt hash costs about a sixth of a second and cannot
be parallelised, so a full file would hold the request for five minutes. The alternatives were one
shared hash for every owner in a file, or a cheaper cost factor - both security decisions taken to
save typing. `maxRows` is declared on the sheet so the Instructions tab states the sheet's own
number: the limit a person reads before they paste and the limit enforced when they upload are one
number, which is the rule that put MAX_IMPORT_ROWS in the declaration file to begin with.

### A defect my own test found, and a fake that was hiding it

The duplicate-email check asked `{ email: { in: [...] } }`, which is case-SENSITIVE. A row typed
`AMINA@example.test` against a stored `amina@example.test` found nothing, so the row was planned as
a new owner - and the unique index is case-sensitive too, so it would not even have failed. It would
have created a second, confusable login for the same person.

The test caught it. What nearly hid it is worse: **FakePrisma's exact match ignored
`mode: "insensitive"`** while Prisma honours it, so the fake was STRICTER than the database and the
first fix looked wrong when it was right. A fake that is stricter than the thing it stands in for
reports success for code that fails. Fixed for `equals`, `in` and `notIn`, and planted.

### The gate

**15 plants for this half, 80 of 80 across the engine** - 16 were written and one was DELETED, because the suite called it a hole and the plant was what was wrong: it added a password to the owners export's query, and a column the query selects can never reach a cell, because the cells are built from the declaration over an explicitly constructed row. That property is now proved directly instead. A plant that shows a guard is unnecessary is worth recording as that rather than swapped for a different break to keep the number round. And a new one on the gate itself: a test
now fails if `scripts/sheet-engine-plants.py` does not parse, proved both ways. That exists because
the runner was committed broken once - a copy that had never been run is not a gate - and the suite
should be what notices, not me.
