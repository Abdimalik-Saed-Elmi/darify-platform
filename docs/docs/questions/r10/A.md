# Round 10, item A: the building-level owner, the company-owned flag, and moving a building between the three lines

**Interrogator:** A. **Read at:** sukaan-api `phase-0/boundaries` @ eab3ecb (worktree `C:\dev\sukaan-wt\b13-p21`), sukaan-web `phase-0/screens` @ ab1e71a.
**Not asked here (item B):** the owner as a Person, and reversing `Person.userId` into `User.personId`. Where A depends on B, the question says so in one line.

## What is there today

**Ownership is per Unit only. No building-level owner exists anywhere.**
- `Building` has no owner field (`prisma/schema.prisma:718-777`). `propertyManager`, `managerPhone` and `managerEmail` (`:739-741`) are free text, not an owner. `isHeadOffice` (`:744`) is a label (ADR-023).
- `Ownership` is Unit + owner + dates + `ownerShare` (`schema.prisma:896-949`). `ownerId` is a **required User** (`:913-914`), so the Company itself cannot hold an Ownership row (item B).
- Registration (`BuildingController.ts:381-573`) creates the Building, its Property and Address, and optionally auto-generates Units (`:539-557`). It creates no Ownership. The web wizard (`BuildingFormWizard.tsx`) never mentions an owner.
- "One landlord recorded fifteen times" is true of storage: one Ownership row per Unit. The *entry*, though, is already one action. `POST /owners/:ownerId/ownerships/bulk` (`UnitAssignmentController.ts:885-1040`, web `BulkAssignUnitsDialog`) writes one row per Unit in one transaction.
- **The demo contradicts the ruling.** None of the three demo buildings has one owner (`src/prisma/demo-company.ts:121-135`):
  - Hodan Towers has 2 owners.
  - Bakara Plaza has 3 owners, plus 2 shops with no owner, "the Company's own".
  - Waberi Heights has 3 owners.

  The golden master is built on this seed (ADR-049).

**"Company-owned" already exists, but only as the absence of an owner.** A Unit with no active Ownership:
- posts rent to Rent Income (`services/books/rent-posting-plans.ts:77-79`, and `:128` for payments);
- writes no Owner Ledger rows (`services/owner-ledger.service.ts:166`, "Returns null on a Unit with no Owner");
- gets no Management Charge (`services/owner-invoice/owner-invoice.service.ts:244-251` reads only Ownerships of `PROPERTY_OWNER` logins);
- holds a Mandate with `ownershipId` and `representativeOwnerUserId` null (`schema.prisma:1003-1005`).

The same state also means "owner never entered". ADR-023 says such Units are *not* the Company's own, and marks their Mandates `BACKFILL_ASSUMED` (`:986`). Today the postings cannot tell the two apart.

**Moving Units between lines:**
- Three role tables follow one core rule set: `pm_rental_units`, `sales_inventory_items` and `assoc_units` (`src/areas/core/unit-roles.ts:17-24`). Each attach or detach writes a Unit Event. Periods are half-open. Nothing is ever deleted.
- **PM's role table is empty.** `RentalUnit` "no existing Unit has a row. Nothing backfills it, and no PM code reads or writes it" (`src/areas/pm/rental-unit.service.ts:11-13`; F-13 carried to step 9). In practice PM membership is the Mandate, and every live Unit has one (ADR-023).
- The only crossing is the **unit handover** (`src/areas/core/unit-handover.ts:13-27`): one Unit, sales → pm or sales → assoc, driven by a closed Deal, and it changes the Owner. Nothing does pm → assoc, assoc → pm or pm → sales. Nothing works on a whole building.
- Leaving sales is refused while a listing is open (`inventory-item.service.ts:55-63`, F-3).
- Joining an association needs the caller's full quota schedule (I-5, `association.service.ts:146`).
- A sale with no recorded seller is refused (`ownership.service.ts:191`, `NO_RECORDED_SELLER`; I-2). So a company-owned building cannot sell its units today.
- One transaction over many Units has already overrun the 20-second limit twice:
  - the levy run, at 42 Levies (`levy-run.service.ts:612`, C-8);
  - the bulk payment (H-20).

## Estimate and what migrates

| Piece | Days |
|---|---|
| Building owner + company-owned flag on `Building` (core), registration API, frozen-response omit (ADR-018) | 1.5 |
| Inheritance: the building owner writes each Unit's Ownership through the core service (A1 (a)) | 2 |
| Override setting, PM refusal, whole-building change of Owner (one Mandate rollover per Unit, ADR-025) | 2 |
| Company-owned postings decided by the flag, Company Person as owner (after B's slice), ledger review | 3 |
| PM role-table backfill (step 9 remainder, F-13), so PM has something to detach | 1.5 |
| Whole-building move: plan/preview, attestation, guards, three role tables, resumable apply, Unit Events | 4 |
| Web: owner field (item C), override switch, move dialog with its refusal preview | 3 |
| Demo seed, golden master and tests | 1.5 |
| **Total** | **about 18.5 (range 16-22); about 15 without the web** |

**What migrates.** There is no production (ADR-049), so only the demo seed and the harness fixtures migrate:
- 3 buildings with mixed owners (A4, A5);
- 2 shops with no owner (A4);
- the Mandates;
- the empty PM role table, backfilled with one open row per live Unit.

Choosing A1 (b) would add about 8-10 days, because every owner reader would need repointing.

---

## Questions

### R10-A1. Is the building owner entered once and copied to every unit, or do units stop holding an owner of their own?
- **Evidence:**
  - Ownership is core, per Unit, dated and never deleted (ADR-004).
  - Unit History (ADR-012), the Mandate (ADR-025), the owner ledger, the Management Charge, sales' seller check and assoc's owners register all read per-Unit Ownership (`owner-ledger.service.ts:152-166`, `owner-invoice.service.ts:244`, `ownership.service.ts:191`).
- **Options:**
  - (a) The building owner is a building-level fact. The system writes each Unit's Ownership from it, through the one core service. Entered once, stored per Unit.
  - (b) Units read the owner through the Building. No per-Unit row exists unless overridden.
- **Default proposed:** (a). Every reader stays as it is. History stays per Unit. A later sale of one flat is an ordinary per-Unit change.
- **If wrong:** moving to (b) later means repointing every owner reader and rewriting Unit History's ownership events (about 8-10 days, plus a golden-master change).
- *Blocks A and C* (C's owner field).

### R10-A2. In property management, who may switch on a per-unit owner, and at what level?
- **Evidence:**
  - The ruling: "a per-unit override kept possible but off by default in property management".
  - Today any Unit takes any owner. Bulk assign reassigns a Unit with `confirmReassign` (`UnitAssignmentController.ts:973-980`).
  - PM deals with one Representative Owner per Unit (ADR-004).
- **Options:**
  - (a) A switch per building, Company admin only, with a recorded reason. While it is on, a Unit may name its own owner and the Unit keeps its own owner statement.
  - (b) A per-Unit exception with no building switch.
  - (c) Never in PM: a building with several owners must be an association.
- **Default proposed:** (a). While the switch is off, giving any Unit an owner other than the building owner is refused.
- **If wrong:** (c) would strand the demo and any mixed block now under PM (A5). (b) gives no single place that shows a building is mixed.
- *Blocks A.*

### R10-A3. Can a building be registered before its owner is known?
- **Evidence:**
  - "Required at registration."
  - ADR-023's lesson: a placeholder owner soon looks like a recorded fact.
  - If "the Company owns it" is the easy choice on the form, rent quietly becomes Company revenue (A7).
- **Options:**
  - (a) Strictly required: a named owner, or "the Company owns it".
  - (b) "Owner to be confirmed" is allowed, but no Lease may start and no rent run includes the building until the owner is set.
- **Default proposed:** (b). It never makes money on a guess. "The Company owns it" must be chosen on purpose, and is never the default value.
- **If wrong:** under (a), staff pick the Company to get past the form, and rent on someone else's building posts as revenue. Unwinding that means re-posting every rent Invoice.
- *Blocks C.*

### R10-A4. How do existing per-unit owners collapse into a building owner?
- **Evidence:**
  - Mixed buildings exist in the demo (Hodan 2 owners, Bakara 3 + 2 unowned shops, Waberi 3; `demo-company.ts:121-135`).
  - ADR-003 forbids guessing identity.
  - ADR-023 forbids treating an unowned Unit as the Company's.
  - There is no production (ADR-049).
- **Options:**
  - (a) A building whose live Units all share one active owner gets that owner, with the override off. Any other building gets no building owner, the override on, and a line in the migration report.
  - (b) The owner of the most Units becomes the building owner, and the rest become overrides.
  - (c) Nothing migrates until a person picks an owner for each building.
- **Default proposed:** (a). Units with no Ownership stay with no owner and keep `BACKFILL_ASSUMED`. They are never counted as the Company's.
- **If wrong:** (b) is a guess written as a fact. Undoing it means finding which building owners were chosen by a count.
- *Blocks A.*

### R10-A5. Does the demo change to fit the ruling, or keep its mixed buildings?
- **Evidence:**
  - Every demo building breaks "one owner in PM".
  - The golden master's baseline is the demo seed (ADR-049, ADR-016).
  - The diff guard and the page comparison apply at every landing (the brief).
- **Options:**
  - (a) Keep the seed. The three buildings migrate under A4 (a), with the override on.
  - (b) Rewrite the seed so each building has one owner, and re-baseline the golden master once.
- **Default proposed:** (a). The golden master does not move, and the demo shows the override working.
- **If wrong:** (b) later is a one-off re-baseline (about 1 day) plus re-shooting the Features Guide pages that show owners.
- *Does not block.*

### R10-A6. Is "the Company owns it" set for the whole building, or can it differ unit by unit?
- **Evidence:**
  - The ruling puts the flag on "the owner record".
  - Bakara Plaza mixes owned flats with 2 shops "the Company's own" (`demo-company.ts:121, 127`).
- **Options:**
  - (a) Building-level only.
  - (b) Building-level and inherited, and an overridden Unit may name the Company as its owner.
- **Default proposed:** (b). It falls out of A2 at no extra cost.
- **If wrong:** under (a), a company that owns two shops in a block it manages for others cannot record that truthfully.
- *Blocks A and C.*

### R10-A7. When the Company owns a building, do the postings follow the flag, or whether an owner row exists?
- **Evidence:**
  - Today the rent side is chosen by whether an active Ownership exists (`rent-posting-plans.ts:77-79`, `pm-books-adapter.ts:349`).
  - If the Company is given an Ownership row (A8 (b)), that same code would post rent to Owner Funds Payable *to the Company itself* and take a Service Fee from it.
  - The owner-charge path (`owner-charge.service.ts:18`) charges unit expenses to the active owner.
- **Options:**
  - (a) A company-owned Unit posts exactly as an unowned Unit posts today, decided by the flag:
    - rent goes to Rent Income;
    - no Owner Funds Payable, no Uncollected Owner Rent, no Service Fee, no Management Charge;
    - unit expenses are Company expenses, not owner charges;
    - deposits are unchanged.
  - (b) As (a), plus a notional internal owner account for portfolio reporting.
- **Default proposed:** (a). The branch moves from "has an owner row" to "the owner is the Company", and passes ledger review.
- **If wrong:** (b) later is a report, not a re-posting, which is cheap. Getting the branch wrong is expensive: rent booked as a liability to oneself has to be re-posted Invoice by Invoice.
- *Blocks A (ledger review).*

### R10-A8. How is "the Company owns this unit" recorded?
- **Evidence:**
  - `Ownership.ownerId` is a required User (`schema.prisma:913`). The Company has an organisation Person (`isCompanySelf`, `:1635`).
  - ADR-007 says company-owned Units have a Mandate "with the Company as Owner". The code holds that as null (`:1003-1005`), which is indistinguishable from `BACKFILL_ASSUMED`.
  - A sale needs a recorded seller (I-2).
- **Options:**
  - (a) No Ownership row; the flag only. Units cannot be sold until the owner is recorded (I-2), and Unit History shows no owner.
  - (b) An Ownership row naming the Company's own Person, with the postings following the flag (A7).
- **Default proposed:** (b), once B's first slice lets an Ownership name a Person with no login. Until then, (a) with the sale refusal named. *Depends on R10-B (an owner without a User).*
- **If wrong:** if (a) stays, a developer selling its own building hits `NO_RECORDED_SELLER` on every unit.
- *Blocks A.*

### R10-A9. Can the flag change later: the Company sells the building to an investor, or buys one it manages?
- **Evidence:**
  - A change of Owner closes the Mandate and opens a new one (ADR-025).
  - The rent belongs to the Owner of the period (ADR-046 M6-Q1).
  - PM refuses a change of Owner while rent before the date is open (`pm/unit-handover.ts`, `RENT_OPEN_BEFORE_TRANSFER`).
- **Options:**
  - (a) The flag is never edited. A change is a dated change of Owner for every Unit, under the same refusals.
  - (b) An editable field.
- **Default proposed:** (a).
- **If wrong:** under (b), one edit relabels past rent between revenue and owner liability, with no transaction behind it. The trial balance would no longer match the documents.
- *Blocks A.*

### R10-A10. In an association, who is the building's "one owner"?
- **Evidence:**
  - The ruling: "every building has ONE owner … the single party the company accounts with". In associations, sub-owners hold units with a quota.
  - The Association already has its own Book (ADR-009).
  - It is not a Person, and it has a Property but no Building (`schema.prisma:4055-4073`).
- **Options:**
  - (a) The Association itself, recorded as an organisation Person.
  - (b) The developer or original owner, kept for the record only.
  - (c) An association building has no building owner. The field applies to PM and sales only.
- **Default proposed:** (a). It is the party the Company contracts and accounts with. *Depends on R10-B (an organisation Person with no login).*
- **If wrong:** under (b), the Company "accounts with" someone who has no claim on the money. Under (c), a move into an association leaves a required field empty.
- *Blocks A.*

### R10-A11. Does moving a building take it out of its old line, or add a line beside it?
- **Evidence:**
  - A Mandate and an association membership may be active on one Unit at once (ADR-007).
  - A Unit may be let while it is for sale (I-4).
  - The ruling says "attach and detach every unit at once".
- **Options:**
  - (a) Always exclusive: detach the source, attach the target.
  - (b) Add and remove lines independently.
  - (c) Exclusive by default, with "keep Property Management running alongside" offered where the decisions above allow both at once (PM with an association, PM with sales).
- **Default proposed:** (c).
- **If wrong:** under (a), an association whose owners still want their flats let must take them back out of the association, one at a time.
- *Blocks A.*

### R10-A12. Does a building move ever change who owns the units?
- **Evidence:**
  - Today's only crossing changes the Owner, because it is a sale (`core/unit-handover.ts:13-27`).
  - In PM there is one owner; in an association there are many. A PM → association move with no sale gives a one-owner association, and association → PM needs one owner for every unit.
- **Options:**
  - (a) Never. A move changes lines only. Owners change only through a sale handover (per Unit) or a change of building owner (A9).
  - (b) A move may carry an owner change, with the Owner side handled as a sale.
- **Default proposed:** (a). Leaving an association for PM is refused while units have different owners, unless the override (A2) is switched on as part of the move.
- **If wrong:** under (b), a move becomes a sale without a Deal: no price, no title check, no double-sale hold (ADR-006, section H).
- *Blocks A.*

### R10-A13. What does "detach from property management" close, when PM's role table is empty?
- **Evidence:**
  - `RentalUnit` has no rows, and nothing reads it (`rental-unit.service.ts:11-13`; F-13).
  - Every live Unit gets an open Mandate, because leaving one out "would silently stop them being let" (ADR-023).
- **Options:**
  - (a) Backfill `RentalUnit` first (step 9 remainder). A detach closes it and the Mandate together. ADR-023 is amended to read "every live Unit in PM".
  - (b) Close the Mandate directly, with no role row.
  - (c) PM is never detached; buildings are only added to other lines.
- **Default proposed:** (a).
- **If wrong:** (b) makes the Mandate a role table it was not designed as. A later backfill then needs to reconstruct periods from Mandates.
- *Blocks A.*

### R10-A14. Leaving property management: what happens to open leases, unpaid invoices and owner balances?
- **Evidence:**
  - The handover never writes the Lease (`pm/unit-handover.ts:22-26`).
  - Switching a Module off allows collections and payouts but no new business (ADR-008).
- **Options:**
  - (a) Refused while any Unit has an active or pending Lease, an unpaid Invoice, or an owner balance not paid out.
  - (b) Allowed. PM keeps the existing Leases to their end in a wind-down state, collecting but not renewing.
  - (c) Only possible with "keep PM alongside" (A11 (c)).
- **Default proposed:** (a), unless PM is kept alongside. A move never ends a Lease.
- **If wrong:** under (b), tenants pay a line the building has left, and nobody owns the arrears.
- *Blocks A.*

### R10-A15. Leaving an association: what happens to unpaid levies, an unfinished levy run and the reconciliation?
- **Evidence:**
  - Levies are the Association's money, never the Company's (CONTEXT.md).
  - The three-way reconciliation blocks a period close on any difference (ADR-045 control 4).
  - No posting yet moves money between the Company and an association (ADR-045 amendment).
- **Options:**
  - (a) Refused while any levy is unpaid, a levy run is in progress, or the latest reconciliation is not MATCHED.
  - (b) Allowed. The unpaid levies stay the Association's receivables, collectable after the move.
- **Default proposed:** (a).
- **If wrong:** under (b), money is left in an Association with no Units, and no posting exists to move it.
- *Blocks A.*

### R10-A16. Leaving sales: what happens to open listings, deals and double-sale holds?
- **Evidence:**
  - An open listing already blocks a unit's detach (F-3).
  - Deal states run LISTED → OFFER → RESERVATION → CLOSING → CLOSED, or WITHDRAWN, FALLEN_THROUGH or FORFEITED (`schema.prisma:4127-4136`).
  - Deposits sit in the books (R9-29).
- **Options:**
  - (a) Refused while any Unit has an open listing, a Deal not in a final state, or an unresolved hold.
  - (b) The move withdraws listings and lets deals fall through automatically.
- **Default proposed:** (a). Sold Units have already left by handover. Only unsold Units move.
- **If wrong:** under (b), a buyer's deposit is held against a deal the system closed on its own, which is a refund dispute.
- *Blocks A.*

### R10-A17. What must the person moving a building attest, and who may do it?
- **Evidence:**
  - A Unit Event records who authorised it, and crossings between modules become required in Phase 1 (ADR-044).
  - Staff have no Person yet, so the handover records null (I-8).
  - A second signature is a role plus a threshold (ADR-015).
  - A sales hold note must be at least 20 characters (H-15).
- **Options:**
  - (a) Company admin only, with a reason of at least 20 characters, plus a supporting Document when entering or leaving an association (a board or owners' resolution) or PM (the management agreement). It is recorded as one building-level move record and one Unit Event per Unit, sharing a context.
  - (b) As (a), plus a second signatory.
  - (c) A confirmation click only.
- **Default proposed:** (a). A preview lists every refusal before the person attests. *Depends on R10-B (staff as Persons) for the authoriser's name.*
- **If wrong:** under (c), there is no evidence of who agreed that an association's money stopped being managed.
- *Blocks A.*

### R10-A18. Must a move of a large building be all or nothing in a single step?
- **Evidence:**
  - One transaction over 42 Levies overran 20 seconds (C-8), and so did bulk payments (H-20).
  - Registration allows 500 Units in one batch (`BuildingController.ts:471`).
- **Options:**
  - (a) One transaction, with a cap on Units per move.
  - (b) A recorded move plan applied unit by unit and resumable. The building shows as "moving" until the plan is complete, and nothing else may change it meanwhile, as the levy run does (C-8).
- **Default proposed:** (b). "One operation" means one attested decision with one record, not one database transaction.
- **If wrong:** under (a), a large block fails partway on a timeout and the move has to be retried by hand.
- *Does not block* (the builder decides inside A).

### R10-A19. Are the building owner's fee terms entered once for the building too?
- **Evidence:**
  - The Service Fee and extra fees are per Unit, on the Unit's Mandate (`UnitFeeSettings`, `schema.prisma:951-978`).
  - The Management Charge rate is per Unit Type or a per-Unit override (ADR-005).
- **Options:**
  - (a) A building-level default copied to each Unit's Mandate, still editable per Unit.
  - (b) Stays per Unit, as today.
- **Default proposed:** (a). It ends the other "fifteen times".
- **If wrong:** (b) later costs nothing to keep, while removing (a) later means checking which per-Unit values were copies.
- *Does not block.*
