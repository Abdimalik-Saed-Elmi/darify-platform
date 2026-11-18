# The prices, and what they would land on today

> | | Per company, per month |
> |---|---|
> | **Property Management** | **$100** |
> | **Association Management** | **$50** |
> | **Real Estate** | **$50** |
> | **Buildings included** | **5** |
> | **Each building over 5** | **$5 per month** |
>
> "So an association-only company is **$50**, a property company is **$100**, and a group running
> all three is **$200** — **not $300**. … **Units are free. Staff logins are free.** … **These are
> version 1 of each plan.**"
>
> — the owner, 18 November 2026, 03:10

**The versioning machinery is real and ready.** `SubscriptionPlanVersion` exists with
`monthlyPrice`, `setupPrice`, `pricePerExtraBuilding`, `maxBuildings`, `maxStaffUsers`,
`effectiveFrom` and a **required `reason`**; `CompanyMembership` pins a company to a version, and
the schema comment already carries his rule — *"The day someone edits the Growth plan to please one
client, every other Growth client changes too."* Putting the prices in is an append, exactly as he
says.

**What they would land on is a different shape from the one he priced**, and this is the thing to
settle before anyone types a number in.

## 1. His prices are per product; the system has one plan per company

`Company.currentPlanId` is a single plan. `CompanyMembership` is a single plan version. There is no
row anywhere that says which of Property Management, Association Management and Real Estate a
company has — **I looked for it: no enum, no boolean, no join table, no `businessType`.** The areas
(`src/areas/pm`, `src/areas/assoc`) are separated in the code, but nothing records that a company is
entitled to one and not another.

So "an association-only company is $50" has nothing today that can tell an association-only company
from a property one.

**What I would build, and the recommendation I am taking rather than leaving as a question:** the
plan row stays one per company and becomes the **rate card** — a per-product price, not a tier — and
the company's monthly charge is computed as *(sum of the products it has) + ($5 × buildings over
5)*. That keeps one membership, one version pin, one audit trail, and makes his $200-not-$300
arithmetic a property of the products rather than seven plan rows for seven combinations. It needs
one new thing: a record of which products a company has.

## 2. The three plans that are seeded contradict every number he set

`src/prisma/seed.ts` seeds Starter / Professional / Enterprise:

| | Starter | Professional | Enterprise | his ruling |
|---|---|---|---|---|
| monthly | $99 | $199 | $399 | $100 / $50 / $50 **per product** |
| setup | $650 | $800 | $1,500 | not mentioned — **and he has never set one** |
| buildings | 1 | 2 | 5 | **5 for everyone** |
| units | 20 | 120 | unlimited | **free, and the cap is out** (his ruling of 17 November) |
| staff | 2 | 15 | unlimited | **free** |

These are tiers by size. His pricing is by product, with size free except buildings. **Not one of
the five rows survives.** The seed is the demo's, not a customer's, so nothing is mis-sold today —
but it is what a new environment gets, and it would teach the wrong model to anyone reading it.

## 3. The features table is a price list, not a gate

`SubscriptionPlanFeature` carries fifteen keys (`owner_portal`, `hrm_payroll`, `payment_integration`
…). **Nothing in the application reads them.** I checked every use: they are created, listed, edited
and deleted by the platform screens and never consulted by a route, a service or a guard. So they
describe what a plan is sold as; they do not decide what a company can do.

That matters for the build: switching a product on cannot mean writing a feature key, because a
feature key does nothing.

## 4. What is actually blocked, and what is not

**Nothing is blocked on him** — he said so, and it is true. The order he gave puts the commercial
build after the five paths, the default flip, un-record and the money items, and that order is
right: the prices are a decision, and the decision is made.

What the build needs when it comes up, in order:

1. **A record of a company's products**, which does not exist. One field, three values, versioned
   with the membership so a company that adds Real Estate in March is billed for it from March.
2. **The rate card**, as version 1 of each product at the prices above, with `reason` saying it is
   the first real pricing.
3. **The charge**, computed rather than stored: products + extra buildings, in minor units (money
   lane item 3, already queued).
4. **Retiring the three seeded tiers** so no environment is born with them — and if any real company
   is on one, it stays on it, pinned, exactly as his rule says.
