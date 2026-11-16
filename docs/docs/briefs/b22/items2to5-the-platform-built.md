# Items 2 to 5: the platform, built

His order of 05:10, and what each one came to. Item 1 has its own brief
(`item1-off-means-gone.md`); this is the rest.

---

## Item 2 — Plans as data (API `d1c49ad`, web `51378dc`)

**His four rules are four functions now, not four conventions.**

| Rule | What it is in the code |
|---|---|
| "A plan in use cannot be deleted, only retired" | There is **no delete route**. `POST /:id/retire` is allowed *while* companies are on it, because that is what retirement is for; a retired plan cannot be re-priced, cannot be assigned to anybody new (refused in the API, not merely hidden on a screen), and can be put back on sale |
| "Changing a plan's price does not silently change what a company pays" | `SubscriptionPlanVersion`: one priced snapshot per change, with who, when and why. `CompanyMembership.planVersionId` pins what a company joined on. A price change **appends** a version and moves the plan's own mirror — what a *new* company would be sold — and touches no membership |
| "Every plan shows how many companies are on it" | A column on the screen, from a counted read |
| "Discounts are overrides on a company, never a new secret plan" | Item 3, and there is no route here that could do it otherwise |

**A plan carries what §2 says it carries**, including the one that was missing: **the price per extra
building**, because an allowance without a price for going over it is not a plan.

**`maxUnits`: counted by nothing, shown nowhere, and still there.** This is the one place I did not
follow §2 to the letter, and the reason is ADR-018: the key is pinned in a frozen response
(`company-core-lists.characterisation`). It is defaulted to `-1`, read by no price and shown on no
screen. It is the same judgement that kept `totalApartments`, which you approved.

**And the invariant that makes the versions trustworthy:** a priced plan always has a version behind
it. Both seeds write one, and the demo's membership is pinned, so it is true everywhere rather than
only where the service happened to run.

## Item 3 — Overrides (API `fd4a05d`, web `8efa3ba`)

**A record with a reason and a date, never an edit.** `CompanyOverride` holds a discount (money or
per cent) or extra buildings. Nothing is editable: an override is **granted**, and it is **revoked**
with its own reason and its own date, so the record reads as what happened rather than as what is
true now. The panel on a company's page shows both, with the revoked ones struck through.

The other two kinds you named already had homes and are not duplicated: a module they did not buy is
an Entitlement with `source = manual_override`, and a trial end date is `trialEndsOn`.

**And the one calculation of what a company pays** — the pinned version's price, plus the buildings
over the allowance at the pinned rate, less the percentage, less the money off, never below zero.
The dashboard and the wizard's review paragraph both read it, because the sentence repeated to a
client has to come from one place. **Nothing in it posts anything**: your §1 rule 1 said the
platform's billing is not the companies' accounting, and a test proves no books model is touched by
any of it.

## Item 4 — The platform dashboard (API `941e020`, web `8efa3ba`)

Your blocks, in your order: money, companies, opportunity, health, usage. One read, batched, using
the same arithmetic as a single company's screen.

**Four figures are absent, with no key and no space held for them** — invoiced, collected,
outstanding, revenue-by-plan. A test fails if anybody adds one before §1's invoice exists. Recurring
revenue is there because it has a source, and last month's is computed the same way over the
companies that existed then, which is honest because every input is dated.

The upsell list names who is at or over their building allowance, what they pay, and **what the next
plan would cost** — or says plainly that there is no bigger plan on sale. Health reads the alarms,
the failed scheduled jobs, and the companies nobody has signed into for thirty days.

## Item 5 — The wizard to four steps (web `cbee164`, `51dd7d2`; API next)

**Company · Plan · Administrator · Review.** Branding & docs is out of registration: those screens
exist on day one, and collecting a logo before the company exists is how a registration stalls.

**`businessType`: 42 web sites gone, 0 of them a branch.** The company code used to begin with its
initials; it begins with the company's own initials now, which is the part anybody reads.

**The Plan step does the selling**: the plans a new company may actually be put on (the for-sale
list, so a retired plan cannot be sold by accident), the buildings included, and what one more
building costs — in words. An override can be agreed **at the point of sale**, each with its reason,
and it is granted through item 3's own route once the company exists, so there is one way an override
is ever created. If that grant fails the warning says exactly what to do, because silence would leave
a client believing in a discount nobody recorded.

**And Review opens with the sentence** — what they will pay and what they get, in one paragraph, from
the same inputs the API bills from. It is its own module with eight cases, because a sentence read
out to a client is a promise: it never prints a negative number as a limit, never reads as a list of
fragments, and says that a trial end date switches nothing off.
