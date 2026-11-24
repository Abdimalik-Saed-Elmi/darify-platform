# Ruling K, the mirror case: the design, before a line is written

Phase 1 item 2. Written 15 November 2026 while ruling D is in its ledger review, so that the
reasoning exists before the code and the reviewer of K has something to check it against.

## The ruling

> **Ruling K** — Ruled: **rent is genuinely owed, so allow it; the Service Fee is not owed before
> the role, so refuse it.** (`docs/plans/PATH-TO-COMPLETE.md`, Phase 1)

## The case, as the ledger review found it

A lease that began **before** its unit's Property Management role did. This is not an exotic
shape — it is the **normal** one when a building is ticked into Property Management in the middle
of a letting: roles are dated from the tick, and a unit's role cannot be back-dated before the
building's period began.

Today the two halves of the system disagree about it, which is the owner's own complaint in
ruling J, pointing the other way:

- **The hand screen refuses.** `guardRentInvoiceUnit` refuses an invoice whose days are outside
  the role, and ruling J's exception does not lift it: `leaseAlreadyAllowedCovers`
  (`src/services/rent-invoice-unit.service.ts:84`) requires the unit to have been in the role **on
  the lease's first day**, which in the mirror case it was not.
- **The automatic run bills it.** The bulk run walks from the lease's start and raises those same
  arrears with no role check at all.

So the same rent is refused by hand and raised automatically. One of them is wrong, and the owner
has now said which: the rent is genuinely owed.

## What the ruling means in code — two halves, in two different files

### Half one: allow the rent

`leaseAlreadyAllowedCovers` keeps every condition that proves the lease is real and covers the
days — it exists, it is not archived, it is ACTIVE or PENDING, its own dates can be read, and the
invoice period lies inside them — and **drops the one condition that asks where the role stood on
the lease's first day**.

The sentence it then expresses: *a running lease that covers the period lifts the refusal, however
the unit's role stood when the lease began.*

That is safe only because of half two. Rent follows the lease, which is the tenant's obligation;
the fee follows the role, which is the company's earning.

### Half two: refuse the fee

`postOwnerRentCollection` (`src/services/owner-ledger.service.ts:137`) credits the owner's rent
and takes the Service Fee and any additional fees from the unit's mandate. **It has no date
awareness at all today**: the fee is taken whenever rent is collected.

It gains the period the rent is for, and takes no fee when the unit was not in Property Management
for those days. The rent credit is untouched — the owner is still credited in full.

**The straddle, named rather than guessed.** A period that begins before the role and ends inside
it is the one real question. The test used is **the same all-or-nothing test every other guard in
this system uses**: a lease must be covered for all its days, an invoice for all of its days, a
schedule row for all of its period. So a straddling period takes **no fee**. That errs in the
direction the ruling points — the fee is not owed before the role — and it invents no new concept
such as apportionment by days. **If the owner wants a straddling month apportioned, that is a new
rule and his to make; it is named here so he can.**

**A payment with no invoice** keeps today's behaviour and takes its fee: ruling G already refuses a
hand-entered rent payment unless the unit is in Property Management **on the day it was paid**, so
anything that reaches the fee by that road is inside the role already.

### Where the fee is written, and why this is one site

`SERVICE_FEE` and `OTHER_FEE` rows are written in exactly one place,
`postOwnerRentCollection`; the books mirror the total through `rent-posting-plans.ts:153`, and
every other mention in `src` reads them. So half two is a single-site change with a single test
surface.

## What this must not break

- The owner is credited the rent in full whether or not a fee is taken.
- An existing collection is not re-priced: `postOwnerRentCollection` returns early when rows for
  that reference already exist, and that stays.
- The books' Service Fee Income must equal the fees actually taken — so the figure the books
  receive has to be the one the ledger wrote, not the one the mandate would have charged.
- Ruling J is not widened beyond its own words anywhere else: the only exception that changes is
  the one this ruling names.

## How it will be proved

- A lease that began before the role, running, covering the period: **the invoice is allowed** and
  **no fee is taken**, while the owner is credited the full rent.
- The same lease, with the period wholly inside the role: fee taken as before.
- A straddling period: no fee, and the test says so in its name so the decision is visible.
- A payment with no invoice on a unit in the role: fee taken, as ruling G leaves it.
- The books' Service Fee Income equals the ledger's fee rows in each case.
- Ruling J's own cases unchanged.
- A ledger review, as ruling D had.
