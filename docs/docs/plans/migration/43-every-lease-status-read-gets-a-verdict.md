# 43 — Every lease-status read gets a verdict, and the sweep that finds them is itself measured

**What to build:** One list naming **every** place the code asks a question about a lease's status, each with a verdict: which of ticket 41's three predicates it means, or that it is a legitimate state check and means none of them. Then every site on the list reading its predicate instead of a status literal, a hand-written array or a local `Set`. This exists because the first sweep over the same ground - queue row L4, measured on `origin/phase-0/boundaries` `324c21cc` - reported *"59 sites across 34 files, 13 of them occupancy questions"* and the shortlist of 13 was short in two different ways at once: it dropped four files the sweep itself had found, and the sweep's regex could not see three more files at all. The owner's own correction applies to the sweep as much as to the ruling it corrected: **a rule's reach is a measurement**, and so is a sweep's.

**Blocked by:** 41 - The three lease predicates, built once in NestJS on PostgreSQL.

- [ ] The verdict list exists, every row naming a file, a line, the question that site asks, and which predicate answers it - or "state check, no predicate" with the reason
- [ ] The list is produced by **at least three named searches, not one**: the status literal and enum form, the `status: { in: [...] }` form, and the named-set form (a `Set`, a `const` array, or a shared `where` fragment). Each search's pattern and its per-file counts are recorded with the ref they were taken at
- [ ] The completeness claim is a **measurement**: the list says how its N was arrived at, and a **plant proves the sweep finds an N+1th**. The plant goes on the side of the claim - a new site written in each of the three forms, in a file the sweep has never named, and the sweep must surface all three
- [ ] A site that reads a lease status through a helper (`isActiveLease`, a shared `where`, a derived-occupancy call) is on the list as a site, not hidden behind the helper; the helper is on the list too, with its own verdict
- [ ] No lease-status question is answered by a hand-written status array or a local `Set` anywhere after this ticket, and a test fails if one is reintroduced
- [ ] The three files the first sweep's regex could not see each carry a verdict, written down, whichever way it goes
- [ ] The four files the first sweep found and then dropped from its shortlist each carry a verdict, written down
- [ ] Reviewed by somebody who did not write it; the review re-runs the sweep rather than reading the list

## What the first sweep missed, and which of its two failures caused each miss

Re-measured for this ticket at `spike/b25-lease-predicates` `3bb4cab` (whose parent is the api tip `origin/phase-0/boundaries` `324c21cc`), excluding `*.test.ts`.

**The first sweep's own regex, re-run: 59 sites across 34 files.** Pattern: `LeaseStatus\.ACTIVE|status: "ACTIVE"|status === "ACTIVE"`. Both figures reproduce exactly, so the sweep's arithmetic was right. Heaviest files: `src/services/lease.service.ts` (9), `src/services/utility/utility-unit.service.ts` (5), `src/controller/admin/owner/UnitAssignmentController.ts` (3), `src/controller/admin/tenant/TenantController.ts` (3), `src/services/financial/bulk-invoice-generate.service.ts` (3).

**Failure 1 - the shortlist, not the regex: four files were found and then dropped.** The 13-file list of "files that ask an occupancy question" is a judgment applied to the 34, and it omits four files that the regex had already surfaced:

| file | site | why it is an occupancy or letting question |
|---|---|---|
| `src/utils/occupancy.ts` | `:29-32` `ACTIVE_LEASE_WHERE = { status: "ACTIVE", isDeleted: false }` | this **is** the occupancy question; it is where `deriveOccupancy`, `isActiveLease` and `pickActiveLease` get their answer, and `src/utils/occupancy.test.ts:45-55` asserts a **RENEWED** lease leaves the unit `VACANT` |
| `src/areas/pm/tenancy-encumbrance.ts` | `:39` and `:50` `status: "ACTIVE"` | the **buyer's handover disclosure** - what a buyer is told about the tenancy they are inheriting |
| `src/areas/pm/reservation/reservation.service.ts` | `:103` `CONVERTIBLE_LEASE_STATUSES = new Set(["PENDING","ACTIVE"])`, read at `:477` and `:516` | whether a reservation may convert into this lease |
| `src/services/financial/bulk-invoice-generate.service.ts` | `:238` `status: { in: [LeaseStatus.ACTIVE, LeaseStatus.PENDING] }` | which leases are billed |

**Failure 2 - the regex really was blind to one form: `status: { in: [...] }`.** Three more files are reached only that way and appear nowhere in the 34:

| file | site | the list, written by hand |
|---|---|---|
| `src/areas/pm/unit-handover.ts` | `:209`, `:221` | `["ACTIVE", "PENDING"]` twice - the joint-buyer refusal and the owner-occupier refusal |
| `src/areas/pm/building-attachment.service.ts` | `:272`, `:313` | `["ACTIVE", "PENDING"]` twice - `openLettingsOfUnits` and the leaving-PM check, refusing by the name `ACTIVE_OR_PENDING_LEASE` |
| `src/services/financial/pm-books-adapter.ts` | `:694` | `[LeaseStatus.TERMINATED, LeaseStatus.CANCELLED, LeaseStatus.EXPIRED]` - a hand-written copy of the **ended** set, in a money path. Named by neither the first sweep nor the b25 review |
| `src/services/utility/utility-charge.service.ts` | `:558` | `const ended: LeaseStatus[] = [LeaseStatus.TERMINATED, LeaseStatus.EXPIRED, LeaseStatus.CANCELLED]` - **a second** hand-written copy of the ended set, in a second money path, and in a different order from the first. Named by no sweep, no review and no ticket until this line; found while the orchestrator was verifying the row above |

**And a third form neither search covered: the helper family.** `ACTIVE_LEASE_WHERE`, `isActiveLease`, `pickActiveLease`, `occupancyFromLeases` and `deriveOccupancy` are read at **37 sites across 10 files** at `3bb4cab`. Nine of those files are in the 34; `src/services/unit-occupancy.service.ts` - the service that writes the `Unit.status` cache on every lease state change - is in none of the sweeps. A site that calls `isActiveLease` asks the occupancy question just as plainly as one that writes `status === "ACTIVE"`, and no regex over status literals will ever find it.

**The union, measured and stated as a floor, not a total.** Across those three named searches the union is **39 files** at `3bb4cab` - the 34, plus `unit-handover.ts`, `building-attachment.service.ts`, `pm-books-adapter.ts`, `utility-charge.service.ts` and `unit-occupancy.service.ts`. The site counts (59, 8 and 37) **overlap and have not been de-duplicated here**, because producing the de-duplicated list is this ticket's first deliverable and not a number to be asserted in advance. 39 is a floor, and it moved from 38 while this ticket was being checked: a fourth form of the question would raise it again, which is exactly why the plant above is a criterion and not a nicety.

## Two sites that are already known to be wrong, and are the reason the list is worth its cost

- `src/utils/occupancy.ts:29` reads `status: "ACTIVE"`, so a **RENEWED** lease reports its unit `VACANT`, and `src/utils/occupancy.test.ts:45-55` pins that as correct. One of those two has to change, and the test's own list of statuses - `["PENDING","EXPIRED","TERMINATED","CANCELLED","RENEWED"]`, all asserted `VACANT` - is where it shows.
- `src/services/jobs/lease-auto-expire.job.ts:40` and `src/services/jobs/lease-expiry.job.ts:63` read `status: LeaseStatus.ACTIVE` only, and RENEWED is not in the ended set, so **a RENEWED lease is never expired**. Combined with ticket 41's guard that counts RENEWED, the row occupies its unit for ever.

## Not verified for this ticket

Whether every one of the 59 sites in the first sweep's own regex is genuinely a *lease* status read was not re-checked site by site; the first sweep asserted it and the pattern can also match another model's `status: "ACTIVE"`. The verdict list is where that gets settled, one row at a time, which is the point of it. The first sweep's own caveat is right and is carried: not all 59 are defects - `LeaseController.ts:1184`'s `if (existing.status !== LeaseStatus.ACTIVE)` is a legitimate state check - and "state check, no predicate" is a verdict, not an omission.
