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

## 1. His prices are per product — and the record of a company's products already exists

**I wrote here that nothing records which products a company has. That was wrong, and he caught it
in one line: "the entitlements do."**

`model Entitlement` is one row **per company per capability** — `"pm"`, `"assoc"`, `"sales"` — with a
`source` (plan, add-on, trial, manual override, grandfathered), a `status`, `startsOn`/`endsOn`, an
append-only `EntitlementChange` log beside it, and a derived *current use* in
`src/areas/platform/entitlements/current-use.ts`. It is what "off means gone" switches, and the
Phase 0 backfill gave every company `pm`.

**How I got it wrong is worth recording**, because it is a shape of mistake and not a slip: I grepped
for an enum, a boolean, a join table and a `businessType`, found none, and concluded from their
absence. **The thing I was looking for was a store, and I never grepped for a store.** An absence is
only evidence when you have looked for the thing in the form it would actually take.

**So the rate card stands, and it reads the entitlements.** The plan row becomes a per-product price
rather than a tier, and a company's monthly charge is *(the products its entitlements give it) +
($5 × buildings over 5)*. One membership, one version pin, one audit trail, and his $200-not-$300
arithmetic becomes a property of the products rather than seven rows for seven combinations.

**And the rule that comes with it, his words:** *a company is billed for what it has.* Entitlement
and billing read **one** record, so nobody can be entitled to a product nobody charges for, or
charged for one they cannot open. No second list of products beside the entitlements.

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

1. **Nothing new for the products** — the entitlements are the record, and `EntitlementChange` is
   already the dated history, so a company that adds Real Estate in March can be billed for it from
   March out of rows that already exist.
2. **The rate card**, as version 1 of each product at the prices above, with `reason` saying it is
   the first real pricing.
3. **The charge**, computed rather than stored: products + extra buildings, in minor units (money
   lane item 3, already queued).
4. **Replacing the three seeded tiers, not retiring them** — his ruling of 10:00: *"a new environment
   born with those is a landmine with a long fuse; the first real company created from that seed is
   priced by a demo."* Unit caps against his own ruling that units are never counted, staff caps
   against logins being free, and setup fees nobody has agreed. Any real company already on one stays
   on it, pinned, exactly as his versioning rule says.
