# The required-scalar check: where the line goes

> "Worth it. Not in one go, and not opt-in either, because a check that is off by default is a check
> nobody runs… **Fix the shared seed factory once** and most of the number disappears without touching
> 258 suites. So: the factory first, then measure what is left. **If the remainder is small, turn the
> flag on by default and delete it.** If it is not, bring me the number and we will decide where the
> line goes. A flag that lives for ever becomes another `run-gates.sh`."
>
> — 17 November 2026, 05:30

**The remainder is 269 tests in 100 suites. That is not small, so here is the number.**

**A correction first: there is no shared seed factory.** Every suite seeds inline with `h.db.seed(...)`,
so the one place to fix was `FakePrisma.seed` itself, which is where this went.

---

## What has already gone

Measured, not estimated — and your estimate was right in shape:

| | tests failing | suites | field misses |
|---|---|---|---|
| with the check on, before any of this | **799** | 264 | 2684 |
| after the company block | 302 | 113 | 391 |
| after `unit.floorNumber` | **269** | 100 | 326 |

`company` was **2563 of the original 2684** on its own: city 548, phone 548, email 548, timezone 446,
country 402, currency 65.

**The fill is an allowlist, not "fill every required string"**, and the data is what drew the line. The
company block is contact and locale — background to every test that omits it. The remainder is money,
identity, access and concurrency, and a fake must invent none of those: inventing a `rentAmount` puts a
number nobody chose into a money test, inventing a `role` decides an access test's answer for it, and
inventing a `version` hides the very conflict a version column exists to catch.

All six company fields *are* read in production, every time behind a fallback (`company?.currency ??
"USD"`). That is not a reason to leave them undefined — it is the reason filling them is more faithful.
`undefined` is the state real Mongo cannot produce, and the fallback exists to paper over it.

## What is left, field by field

| misses | field | what it is | mine to invent? |
|---|---|---|---|
| 90 | `user.password` | a hash | **your call** — background to almost every test, but inventing one could let an auth test pass vacuously |
| 54 | `listing/deal/reservation.stateChangedAt` | a state-machine instant | **no, and this one I checked** — see below |
| 47 | `participationQuota.version` | optimistic concurrency | no: it would hide the conflict the column exists for |
| 34 | `listing.currency` | a currency code | **recommend yes**, exactly as `company.currency` |
| 12 | `utilityCompany.type` | electricity / water / … | no: a discriminator decides behaviour |
| 8 | `subscriptionPlan.setupPrice` | money | no |
| 7 | `financialPayment.paymentMonth` | which month money belongs to | no |
| 7 | `company.name`, `user.name` | identity | no |
| 5 | `user.role` | access | no |
| 4 | `lease.rentAmount` | money | no |
| 4 | `companyMembership.startDate/endDate` | a period | no |
| 4 | `reservation.depositAccountId`, `depositReceivedAt` | money | no |
| 3 | `invoice.tenantId` | identity | no |
| 2 | `unit.unitNumber` | identity | no |
| 1 | `financialPayment.paymentMethodId` | money | no |

**`stateChangedAt` is the one worth your eye**, because it looked exactly like safe bookkeeping and it is
not. `transitionDate({ lastChangedAt: reservation.stateChangedAt })` and `closedOn:
businessDateOf(deal.stateChangedAt, zone)` mean **a deal's closed-on business day is computed from it.**
Inventing it would put a date nobody chose into a date calculation — which is precisely the fault that
started this, where a seeded invoice with no `periodStartDate` crashed `dayIndex` and the
characterisation recorded the resulting 500 as the expected answer.

`unit.floorNumber` went the other way, and only because I checked: it is **validated and never branched
on** (`floorNumber < 1`, `floorNumber > buildingFloors`, and two pass-throughs), so `1` is a valid floor
and no answer moved.

## What I recommend

**Add `listing.currency` (34) and decide `user.password` (90).** That leaves:

- with both: **145 misses, and I would expect the flag on by default and deleted** at that size;
- with currency only: 235;
- with neither: 269.

Everything below those two is a field a test should name, and 50-odd suites naming the money, the role
or the identity they actually depend on is work worth doing rather than work to be automated away.

**One thing to know before you choose.** Each addition moves the characterisations, because a frozen
answer recorded the impossible row. Both of tonight's were pure additions and I checked them leaf by
leaf first — but if we go further, each step needs the same check, and that check is the slow part, not
the fill.

**And one thing it already found.** `pdfContactPhone` and the whole effective-contact block were `null`
in every recorded PM answer: a letterhead with no way to reach the company on it. The PDF settings were
not wrong — they were faithfully reporting a company that cannot exist. Which is your own sentence
about the fake, arriving somewhere a tenant would have seen it.
