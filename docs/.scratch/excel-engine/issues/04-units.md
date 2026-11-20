# 04 — Units

**What to build:** A unit list imports and exports the way buildings do, except that a unit belongs
to a building and may have a unit type — and the person filling the sheet types the names they know,
not ids they have never seen. "Block B" and "2 Bed Deluxe" resolve, or the row is rejected saying
which name could not be found and what the near matches were.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Match rule: unit number within its building. A clash is rejected, naming the existing unit.
- [ ] Reference resolution by human-readable name, for building and for unit type.
- [ ] An unresolvable or ambiguous reference is a row reason, not a silent null.
- [ ] A building named in the sheet that the user cannot see reads as not found, not as forbidden.
- [ ] Template, export and import all from the one declaration; off means gone.

---

## Built, 20 November.

**Units added a declaration, a source and an importer, and not one route.** That was the whole bet of
ticket 01, and this is the first time it was tested: `/sheets/units/template.xlsx`, `/export.xlsx`,
`/dry-run`, `/import` and `/rejects.xlsx` all work because the key in the URL is now a second entry
in one registry.

**The prefactor again, because there was no unit service either.** `createUnit` did the whole job
inline and `createUnitsBulk` did it a second time in a loop. Both now call
`core/unit-create.service.ts`, which holds what a Unit cannot be created without: its Building's
Property (ADR-006), the floor rule - which is the BUILDING's rule, not the unit's - the unit type
belonging to this Company, and the Unit with its RentalProfile (ADR-005) in one transaction. The
static create-ban covers the Unit now, with one named exception: `autoGenerateBuildingUnits` writes
up to five hundred units with a single `createMany`, and turning that into five hundred calls to buy
a tidier rule would be a real regression on a live path.

**A row that points at something else, which is what this ticket was for.** The building and the unit
type are resolved by the names people type, case and spacing ignored. A name that finds nothing gets
the near matches - *There is no building called "Barakah Apartments". Did you mean "Baraka
Apartments"?* - and a name that finds two is refused rather than guessed, because picking one would
attach units to the wrong building and nothing would look wrong afterwards. Another company's
building reads as **not found**, never as forbidden: every lookup is scoped to the company, so the
reason cannot tell an outsider that the name exists somewhere else.

**Create-only is matched WITHIN the building**, not across the company. Almost every building has a
unit 1; matching company-wide would reject a migration on its second building. The reason names the
unit as it is *recorded*, not as the person spelled it.

**No money, and the units form is where that bites hardest.** It accepts five rents and a
service-charge override. All six are excluded, with the reason written into the declaration - and
they are not even stored on the Unit any more, since the rents live on pm's RentalProfile (ADR-005).
A rent column in somebody's own file is reported as ignored and no amount reaches a record.

**Stricter than the form, deliberately, in one place.** The form accepts a typed unit-type name as
well as a catalogue id. The sheet resolves against the catalogue or rejects the row: if a sheet can
invent a type, the catalogue stops meaning anything and nobody finds out until a report groups by it.

**Two decisions taken against guessing:**
- *No occupancy column and no occupancy filter.* Occupancy is derived from leases by
  `src/utils/occupancy.ts`, which is mapped to `pm` - core may not read it. The alternative was to
  use `Unit.status`, the ADR-018 cache, which can disagree with what the screen derives. A column
  that sometimes contradicts the screen is worse than one that is absent. The rest of the register's
  filters - building, floor, type, number - are shared exactly, through the same function the
  register now calls.
- *No export-only columns at all*, so the export and the template are the same columns and the round
  trip is exact.

**Three things the tests found, not the reading:**
- The near-match heuristic only did containment, so *Barakah* against *Baraka Apartments* offered
  nothing - on the one case near matches exist for. It is a bounded edit distance now, one or two
  characters depending on length, which stops as soon as the answer cannot be yes.
- The duplicate reason echoed the number the person had just typed back at them.
- `ensureBuildingProperty` is a backfill helper that opens its own transaction, so it cannot run
  inside one; the Properties are resolved before the transaction opens, once per building, exactly
  as the bulk screen does it.

**Eleven defects planted for this ticket and all eleven caught** - 33 across the engine now, baseline
green first, every file restored byte-identical. The runner is `scripts/sheet-engine-plants.py`.
