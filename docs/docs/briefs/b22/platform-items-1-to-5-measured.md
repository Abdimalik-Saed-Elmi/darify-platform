# The platform plan, items 1 to 5: measured before anything is built

`PLATFORM.md` §7: *"Measure each one before building it, in sites and screens, and bring me the
numbers. I would rather cut the sixth than find out on Friday that the second was three days."*

Every number below was counted in the code tonight, not estimated. **Nothing in items 1–5 is built.**
Three findings came out of the counting that change what the items are, and they are at the top
because two of them are faults and one is work you can cross off.

---

## The three findings first

### A. The code cuts a trial off automatically, and you ruled that it must not

`PLATFORM.md` §2, your words: *"nothing is switched off automatically… **No automatic cut-off** — the
first time this product takes a working company's screens away by itself, we will deserve what
follows."*

`src/areas/platform/entitlements/current-use.ts` does exactly that today, in **three branches**:

| Line | What happens now, with nobody touching anything |
|---|---|
| 66 | A **trial** passes `trialEndsOn` → the module drops to read-only (`TRIAL_LAPSED`) |
| 69 | An **active** entitlement passes `endsOn` → read-only (`LAPSED`) |
| 72 | A **past-due** one passes `endsOn` → read-only (`LAPSED`) |

So on day 15 of a 14-day trial, at midnight, the client's product stops accepting work — by itself.
**That is the cut-off you forbade**, and deleting those three branches is part of item 1 rather than
a separate job.

### B. "No reason" is not the module switch. It is the per-user grant

§4 says the audit on the module screen *"today says 'no reason'"*. The company switch is innocent:
**every entitlement change has demanded a reason since ADR-043** — one writer, one service,
`REASON_REQUIRED`, and the platform screen already has a `ModuleReasonDialog`. **Item 6 is done.**

The rows reading "no reason" come from the **other** table: `userModuleAccess`, the per-user grant,
where `reason` is optional and the company-side screen sends none. That is one service line and one
dialog — **35 minutes**, and it is the last piece of item 6 rather than the whole of it.

### C. The platform's money figures have no source yet, and your §1 already knew

§6 says *"Every figure on that screen is a number we already hold."* Four of them are not:
**invoiced, collected, outstanding, and revenue by plan**. There is **no platform invoice model**.
There is a `PlatformPayment` table (companyId, amount, discount, method, membership, completedAt) —
written in exactly **one place** in the whole codebase — and nothing that says what a company was
billed. Recurring revenue can be computed tonight from `CompanyMembership × plan price`; the other
three cannot exist until the subscription invoice of §1 does. **So item 5 splits in two**, and the
money block is the half that waits.

Everything else on that screen I checked one by one, and §6 is right about those: trials with end
dates ✔ (`Entitlement.trialEndsOn`), alarms ✔ (`AuditLog` `PROCESS_FAULT`, no companyId), failed
jobs ✔ (`PostingFailure` `SCHEDULED_JOB`), **nobody signed in for 30 days** ✔ (`User.lastLogin`,
written in 16 places, so it is real), buildings against allowance ✔.

---

## Item 1 — Off means gone

**The fault is real and it is in the sidebar in black and white.** `lockedSection()` replaces every
icon in a switched-off business line with a **padlock** and leaves the line in place. Your sentence
— *"a product that shows you three doors and locks two of them"* — is the literal code.

| What it touches | Counted |
|---|---|
| Doors that vanish the moment the section is dropped | **19 routes** (Association Management 15, Real Estate 4) |
| Sidebar change | **1 file**, `lockedSection` deleted, the section filtered out instead |
| `read_only` sites in the API | **21** across 7 files (14 of them in `current-use.ts`) |
| The vocabulary | `CurrentUseLevel` **3 → 2** (`full` or `none`); `ENTITLEMENT_STATUSES` **6 → 5**; `useAllows`'s read-only branch goes |
| The automatic lapses (finding A) | **3 branches deleted** |
| Web screens carrying a read-only banner or a disabled action | **20 files** in Real Estate and Associations, now dead |
| Existing tests that assert read-only behaviour | **35 cases in 7 files** — every one has to be read and either deleted or re-pointed |
| `ADR-008` | Referenced in **12 places**; it is the ADR that defines read-only, so it is superseded, not edited |
| Route gate | **21 mounts** unchanged in shape: on → through, off → refuse |

**Dashboard, search, reports: nothing to do.** I checked rather than assumed — the admin dashboard
has **0** association or real-estate widgets, there is **no global search** in the product, and the
reports index lists nothing by module (each line's reports live inside the line, so they go with the
19 doors).

**The 35 test cases are the real cost here**, not the deletion. **6 hours 30 minutes.**

**One decision, and I am taking it** (your 01:10 rule): a person who types the URL of a switched-off
module's page lands on **their dashboard, with nothing said**. The other answer was a 404 — but a
404 tells you something is there, which is the opposite of gone. Reversible in one line.

**A second one, and this one I am flagging rather than quietly taking**: `moduleUseFor` mixes two
questions — does the **company** have the module, and is this **user** granted it. Your ruling is
about the company. I am applying "gone" to **both**, so a staff login without a grant sees no
padlocks either; the module-access screen is where access is discussed, not the nav. **If you want a
user who lacks a grant to still see the line, say so and it is a one-line change** — but then the
padlock is back for them.

## Item 2 — Plans as data, with the Plans screen

The model exists and is thin. `SubscriptionPlan` has **22 fields**, and of the seven things §2 says
a plan carries, it holds four: name, monthly price, buildings included, staff logins.

| Missing from the plan | Why it matters |
|---|---|
| **Price per extra building** | §2's whole counting model rests on it |
| **Versioning** | §3 rule 2: a price change must not change what an existing company pays |
| **Retired** (as against `isActive`/`isDeleted`) | §3 rule 1: in use → retire, never delete |
| **Companies on this plan** | §3 rule 3: a count on the same screen |

`maxUnits` **goes**: *"Units are free, and they are never counted for money."*

**There is no Plans screen.** The platform side has nine screens (admin, audit-logs, companies,
messages, modules, reports, setting, settings, user) and none of them is plans; the API has **10
plan routes** already, so the screen is a screen over an API that mostly exists.

**8 hours 45 minutes**: schema and the version rule 2h30, the four API answers 2h, the screen 3h15,
tests 1h.

**Done tonight, because it was my own fresh defect**: the wizard's plan card printed *"Up to 5
building(s), **-1** unit(s), **-1** staff login(s)"* — the sentinel leak from §3, in code I wrote
hours ago. It now reads **"5 buildings · Unlimited staff logins"**, and the unit allowance is gone
because you ruled units are never counted. One helper, `allowance()`, holds the rule.

## Item 3 — Overrides, with reason and date

**Half of this exists and is the better half.** `Entitlement` carries `source`, `startsOn`, `endsOn`,
`trialEndsOn`; `EntitlementChange` records every change; **a reason is already required** (ADR-043).
So *module* overrides are done.

**There is no `Override` model**, and the two overrides that sell — **a discount** and **extra
buildings** — have nowhere to live: `CompanyMembership` holds `planId`, dates and status, and
nothing else. A trial end date has a home already (`trialEndsOn`).

**4 hours 30 minutes**: one model with a required reason and a date 1h30, the API 1h, the company
screen's override panel 1h30, tests 30m. **It must come after item 2**, because a discount is a
discount off a price that has to be real first.

## Item 4 — The wizard cut to four steps, Plan working

The wizard is **1,487 lines** in one file, five steps, **13 named fields**.

**"Cut Business type" — measured, and you are right about it twice over.** `businessType` appears in
**19 places in the API** and **42 in the web**, and the number that matters is this one: **0**.
Zero branches anywhere in the system read its value to behave differently. It is 61 sites of field
that changes nothing.

**Cutting the Branding & docs step** removes **20 field references** from the wizard. Nothing is
lost: those screens exist on the company's own settings.

| | |
|---|---|
| Cut two steps (5 → 4) | 1h15 |
| `businessType` out of 61 sites, 19 of them API and one of them the schema | 2h |
| The Plan step done properly: real allowances in words, price per extra building, **an override at the point of sale** | 2h30 — **needs items 2 and 3 first** |
| The Review paragraph: what they pay and what they get, in one sentence from the system | 1h |
| Tests and the characterisation snapshot (the company-create response is frozen; dropping `businessType` changes it) | 1h15 |

**8 hours**, and **the Plan step cannot be built before items 2 and 3**.

## Item 5 — The platform dashboard

The screen exists and reads **one endpoint**, `/api/v1/global/dashboard/overview`: companies,
buildings, users, total units, property owners, top companies, top owners, SMS. §6 asks for five
blocks in a stated order.

| Block | Can it be built today | Time |
|---|---|---|
| **Money** | **No** — finding C. Recurring revenue, yes; invoiced, collected, outstanding, revenue-by-plan need §1's subscription invoice | 1h of the 1h30 waits |
| **Companies** (total, new, in trial **with end dates soonest first**, past due, switched off) | Yes | 1h30 |
| **Opportunity** (over or within one of their building allowance, what they pay now, what the next plan costs; no building in 90 days) | Yes, after item 2 — "what the next plan costs" needs plans as data | 2h |
| **Health** (alarms by company, failed jobs, nobody signed in for 30 days) | Yes, all three sources are live | 1h30 |
| **Usage** (buildings and logins against allowance; biggest by buildings) | Yes | 1h |

**7 hours 30 minutes** for everything but the money block, which is **1 hour** more whenever §1's
invoice exists.

---

## The numbers together

| # | What | Measured | Blocked by |
|---|---|---|---|
| 1 | Off means gone (+ the automatic cut-off deleted) | **6h30** | nothing |
| 2 | Plans as data, with the Plans screen | **8h45** | nothing |
| 3 | Overrides, with reason and date | **4h30** | item 2 |
| 4 | The wizard to four steps, Plan working | **8h** | items 2 and 3 for its Plan step |
| 5 | The platform dashboard | **7h30** | item 2 for one block; §1's invoice for the money block |
| 6 | The grant's missing reason (all that is left of it) | **35m** | nothing |

**35h 50m in all**, and the order in §7 is the right one: 1 and 2 unblock everything, and nothing in
1, 2 or 6 waits on anything.

**Where I would cut, if 36 hours is more than you want to spend before you see it working:** item 4
is the biggest thing that nobody outside this office touches — platform staff register companies,
and they can live with five steps and a dead field for another week. Items **1, 2 and 6** are the
ones a paying client feels, and they are **16 hours** together.

**And one thing I would do before any of it**, because it is 35 minutes and it is the only line here
that is a fault in front of a client today rather than a feature: **item 6's grant reason**, with
item 1 straight after it.
