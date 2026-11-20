# 07 — Unit types and plots

**What to build:** The two reference lists a migration needs in place before the things that point
at them. Unit types and plots import, export and template like the rest.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] Unit types match on name within the company; plots on their plot number within the scheme.
- [ ] A unit type carrying a default rent is an export column and not an import one — no money in
      through Excel in v1 (01).
- [ ] Both commit through their services; off means gone for both.

---

## Built, 20 November - the unit-types half only.

**There is no `Plot` model in this schema at all**, so the plots half of this ticket has nothing to
import into. That is not a blocker to be waited out: plots do not exist yet as a record, and a sheet
cannot be built for one. Recorded rather than quietly dropped.

**The unit-types half is done**, and it is the sheet a company fills in FIRST even though it is
declared last: a units file naming "2 Bed Deluxe" is rejected until that type exists, because ticket
04 deliberately made the sheet stricter than the form. A route case drives both sheets in order and
proves the second resolves what the first created, in the catalogue's own spelling.

**The service charge rate is excluded, and this is the sheet where that matters most.**
`UnitType.serviceChargeRate` is the monthly Owner Service Charge for every unit that points at the
type: one cell, multiplied by every unit, every month. Money with leverage. A file that carries such
a column is reported as ignored and the planned record carries no rate - both the rule and the record
are planted.

**The name is unique per Company in the database as well.** The check in the plan is there so a
person gets a reason they can read; the constraint stays underneath for the race a check cannot see.

**Five defects planted and all five caught.** One earlier plant had quietly stopped being placeable:
`allowanceResource: null` was no longer a unique anchor once unit types were registered, so the plant
could not be applied - and the suite reported that as a HOLE rather than as a pass, which is the
behaviour the runner was built for. Re-anchored and caught. **46 of 46 across the engine.**
