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
