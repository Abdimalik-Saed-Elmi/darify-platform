# ADR-005 — Rental fields leave Unit physically in Phase 0, by classification

**Date:** 2026-11-05
**Status:** accepted

**Question.** Phase 0 says to strip rental-specific fields out of core. Should they move physically in Phase 0, or be fenced logically and moved later?

**Answer.** They move physically in Phase 0, after every field has been classified:

| Field | Goes to |
|---|---|
| `monthlyRent`, `dailyRent`, `weeklyRent`, `biAnnualRent`, `annualRent` | `pm` (Unit rental profile, keyed on `unitId`) |
| `serviceChargeOverride`, `UnitType.serviceChargeRate` | `pm` (Management Charge rate) |
| `status` (Occupancy cache) | `pm`. Occupancy is a PM-only fact, and core keeps no occupancy |
| `electricityMeterSerial`, `waterMeterSerial`, `usagePurpose`, size and room counts | stay in core (physical facts) |
| `facilityId` / `Facility` | core |

The sequence is: copy the values, repoint every reader and writer, prove it with the characterisation tests, then drop the old fields in a separate, revertible commit.

**Considered options.** Fencing the fields logically in Phase 0 and moving them in Phase 1 was rejected. It postpones exactly the move the mandate says becomes ruinous later.

**What changed because of it.** `Ownership.occupancyType` (also an Occupancy cache) moves to `pm` too, which leaves core Ownership with no rental meaning. No module other than `pm` may ask core whether a Unit is occupied.
