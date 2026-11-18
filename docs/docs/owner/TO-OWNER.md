# To the owner — 18 November 2026, the six numbers

You said: **measure anything whose size is unknown and bring me the number rather than starting it.**
All six are below, each with the decision it leaves you. Nothing large was started.

**Three of your own premises came back wrong, and they are the first thing you should read** — two of
them change what the work is, and one of them was my mistake, not yours.

---

## Read this first: three corrections

**1. Buyers and sellers already point at one `Person`.** You wrote *"I expect buyers and sellers are
not."* They are. `Deal.buyerPersonId` is **required**, `Deal.sellerPersonId` is set on every offer,
and a Deal cannot be opened without an existing Person of the company. No model anywhere stores a
buyer or seller as a name string. What does **not** point at a Person is **PM owner money** — five
models (`OwnerLedgerTransaction`, `OwnerInvoice`, `OwnerInvoicePayment`, `JournalLine`,
`InventoryUsage`) key the owner on their **login id** — and the **building-level owner**, which has
no field anywhere. So item 3 is not "link the buyers", it is "re-key the owner's money", which is
entirely money lane.

**2. There is no duplicate list, so nothing is growing.** You wrote *"that list grows and nobody
looks at it."* There is no model, table or collection for suspected duplicates and no merge code at
all. What exists is a warning computed at the moment of saving (exact phone, national ID or passport
only — not name, not email), returned to the caller and written into the audit log's metadata, which
nothing queries. On one creation path out of four. **A merge screen has no list to show yet**; that
list has to be built before it can be looked at.

**3. The negative-quota defect was never as bad as I said, and that was my claim, not yours.** You
repeated it back from what I wrote. The truth: `quotaScheduleFailures` has refused `basisPoints < 1`
since the file's first commit on **7 November**. I had written, in a comment and in a test header,
that a negative quota *"passed every check there was"*. It did not. **Your point stands in full** —
the sum check alone would pass −2000 and 12000, and I proved that by running your pair through the
rule: it sums to exactly 10000 and the service returns two failures. What my `min(0)` added on
17 November is a refusal at the edge, in the request's own words. Worth having. Not the only thing
standing in the way. Both files now say so, and the commit records it.

---

## The six numbers

| | Measured | Money lane | Verdict |
|---|---|---|---|
| **1. Named-link reservation** | **10–14 days** | 6–8 of them | **Not small.** But see below |
| **2. Token swap** | **10 files** still Sukaan | none | **The tokens did their job** |
| **3. `Person` reading** | see correction 1 | the re-key is all of it | **Not the work you thought** |
| **4. Quota tool** | **~36 h** (30–42) | ~16 h if you count it | Nothing to migrate |
| **5. Payroll gate** | **30–40 h**, 45–60 with the price rule | the price rule only | **The catch-up is safe** |
| **6. Platform invoice** | **~34 h** (30–40), **~45 h** with the rate card | ~15 h | Build now, raise later |

### 1. The named-link reservation — not small, but there is a 4-day version

**10 to 14 working days, 6 to 8 of them money lane.** The token, the public route and the page are
genuine reuse: the invitation flow already has a single-use token, hashed, 72-hour TTL, compare-and-set
on acceptance, a public unauthenticated route behind a limiter, and a public page with the right
states. That half is **4 to 5 days and touches no money**.

**What makes it big is the payment.** Nothing in this system lets an unauthenticated person start a
payment. The gateway rail is welded to a rent Invoice and a Tenant — `WaafiPayTransaction.invoiceId`
and `tenantId` are both **required**, `PAYMENT_RAIL_KIND` has exactly one kind, and
`paymentRailKindOf` throws by design the moment a second one exists. Initiate, finalize, reconcile
and the signed webhook all read the Invoice, across 1,918 lines.

And the risk that would make it worse: **money taken from a stranger for a reservation that then
cannot be made.** A wallet charge is asynchronous; between starting it and the approval the
reservation can become impossible (another hold, a lease on the dates, closed books) — and all of
those are checked *after* the money moved. Nothing reverses a charge automatically today.

> **The offer on the table: a link with no payment on it.** The person opens it, sees the unit and
> the terms, and staff record the deposit exactly as they do now. **4 to 5 days, no money path.**
> That is the whole of your idea except who types the payment, and it is a quarter of the cost.

**Your two decisions, with what the code already implies.** *How long the link lives:* 72 hours is
the only durable token in the codebase, and its own comment says "long enough for a weekend, short
enough that a forwarded e-mail goes stale" — but a reservation's `holdFrom` may not be in the past,
so the life is the **shorter of the TTL and the move-in date**. *When the unit is released:* today an
unpaid link holds nothing, because every reservation is born HELD with its deposit. **The cheap
reading is that the link reserves nothing until paid, first payer wins, and the link's expiry is the
release** — that costs nothing. Making the link itself hold the unit needs a new pre-paid state and
seven lease call sites taught to respect it: **add 1.5 to 2 days.**

### 2. The token swap — the tokens are doing what you paid for

**After swapping the values, 10 live files would still show Sukaan's navy or gold.** Four are the
admin dashboard, six are the rail and top bar. 27 of the 45 literals on the dashboard are inside two
drawn pictures (a skyline and building illustrations) that were always meant to keep their own
colours, so **the real residue is 31 literals in 9 files**.

**But the swap is 25 declarations in `app/globals.css`, not 12.** Twelve name the tokens; thirteen
more hold navy or gold as literals and will not follow them — the rail gradient, the active pill,
four chart colours that copy `--navy-lift` and `--gold` by value, and five navy-tinted text tokens.
Swap only the twelve and the sidebar becomes a navy-green-navy gradient with a blue pill.

Not in that number: the **PWA blue** (`#0078f0`, in the manifest, loading screen and icon generator,
6 files) and **23 logo and icon images**. E-mail and PDF templates use their own palette and the swap
cannot reach them — **which is what you want**, since those are the documents the client sends their
own customers.

**The thing you should decide:** `--navy` and `--gold` are **meanings wearing colour names**. `--navy`
is the primary and interactive colour (`--primary`, `--ring`, `--chart-1`, every link), and in dark
mode it is already a light blue. `--gold` carries three different meanings — an accent, a selected
state, and "Vacant, available to let" on a chart. A rename is mechanical (69 references in 16 files)
but it is part of the job, not separate from it. **And your mockup has no gold.** It has one brand
green plus mint, a flat `#0B1420` sidebar rather than a gradient, and no dark-mode values at all.
Those three gaps are yours: what replaces gold's three jobs, what the rail becomes, and dark mode.

### 3. The `Person` reading — see correction 1

`Person` is **core** (ADR-003), per-company, with every identity field optional at schema level —
including the name. Thirteen models link to it today across pm, core, sales and assoc. **The thin
record is already the rule for tenants** (one of `userId`, name, phone, email, national ID, passport)
but **`POST /admin/persons` is stricter: it demands a name AND a phone or an email.** A person with
only a phone is refused. Five places need loosening to match your rule, and one of them has a
consequence: a name is required to give an owner a login, and without a login a buyer cannot complete
a purchase.

The size that matters is **re-keying PM owner money onto `Person`**: five models, four creator files,
ten books posting-plan files carrying `ownerId`. Three of the five are money models. The backfill is
safe — owner login to Person is one-to-one through a unique index — but this is **all money lane**,
and it is what the temporary `BUYER_HAS_NO_OWNER_LOGIN` gate is waiting on.

### 4. The quota tool — about 36 hours, and nothing to migrate

**Better news than expected.** Quotas are **already effective-dated** (a change writes a new version
and closes the old rows) and **already saved as one balanced operation** over every attached unit —
so two of your three rules exist. **No migration of existing rows is needed.**

**Your rule 3 is also already safe for levies already raised.** A levy run reads the quotas in force
on the period's first day and **snapshots** `basisPoints`, the owner weight and the amounts onto each
levy, and an interrupted run resumes from the stored plan. Nothing re-apportions history. What is
missing is the **forward** half: nothing stops a new schedule taking effect on a past day inside a
period already levied, which leaves the as-of view disagreeing with what the levies carry.

**The inputs:** *by area* exists (`Unit.sizeSqm`, nullable — so the tool needs a refusal for a unit
with no size, and there is a bulk-create bug where a sqft default is written into the sqm field, so
real data may not be trustworthy). *Equal shares* is free. **By value does not exist at all** — no
unit carries a value or price; that is a schema addition. And the arithmetic is partly built already:
a core helper turns integer parts into basis points summing to 10000 with a **named remainder
holder**, which is your rounding rule.

**The risk, at 65%:** a quota schedule sums to 10000 across the whole **Association**, not per
building. The building path refuses an association holding outside units, but the create form can
build one across buildings. If the tool must serve those, "by area per building" no longer balances on
its own — that is a model decision and would roughly double the API half.

**One decision for you, found by running the rule:** the request schema says *"zero is allowed: a unit
may hold no share"* and the service refuses zero by the same `< 1`. The service wins, so the
sentence was false and I have corrected it — but **may a unit in an association hold no share?** It
is other people's money and a refusal either way, so I left it to you rather than picking one.

### 5. The payroll gate — and the thing I was most afraid of is fine

**`assertCatchUpKindsCovered` would not trip.** I briefed this as the thing most likely to turn a
product switch into broken books, and it does not: providers are registered once per process,
unconditionally, and the check looks at that process-wide map, never at a company. The catch-up reads
payroll through Prisma, not through `/hrm`, so a **route** gate cannot touch it. **The gate must sit
at the route and must not touch the adapter** — if anyone instead skips the registration by an env
flag, every company's books break at once, and if anyone puts the check inside the provider, a gated
company's paid-but-unposted salary lines are silently never posted.

**The real problem is stranded money.** An outstanding salary advance can only be cleared through the
payroll pay path or cancelled through the advances route. If HRM goes fully dark, a company with an
advance outstanding has an asset on account 1130 that **no screen can clear or explain** — and that
fails your own test: a payslip and an outstanding advance are questions about their own money. The
pm pattern (writes refused, reads pass) fits better than assoc's "off means gone". **Or the switch
refuses to turn payroll off while advances or unpaid lines exist.** That is your ruling, not a build
detail. Four books screens also link into HRM and would bounce silently.

**Your item 6 report, which you asked for directly: the pm switch is half exposed, and your premise
is stale.** `setEntitlement` **no longer refuses `pm` by name** — that was lifted on 16 November at
20:30. `PUT /global/entitlements/companies/:companyId/pm` exists and works. But the **GET returns
only the switched capabilities**, so the platform screen cannot show pm and its type is still
`"assoc" | "sales"`. **Today pm can be switched off only by a hand-made API call.** That screen also
has stale copy: it says "Off saves it as Read only" while the code sends `suspended`.

**Of your three switch rules:** "at least one business line" — **no check exists**; all three can be
suspended for one company today. "Says what disappears" — the counts are all computable, nothing is
built, and platform reading pm models needs a port. **"The price from the next period" is the
expensive one**: a monthly period boundary exists, but **no per-capability price does**, and the
entitlement takes effect on the *next request* while the price would change next period — a mismatch
nobody has decided. That rule alone is 15–20 h and waits on pricing.

**Scope question for you:** `/hrm/staff` is not only payroll — it creates and disables staff logins
and takes plan seats. Does "Payroll / HRM" take Staff and Designations (10 routes, 2 sidebar entries)
or **only the money six**? Logins can also be managed at `/users`, so nobody gets locked out either
way.

### 6. The platform invoice — build it now, raise with it later

**About 34 hours, 15 of them money lane; about 45 with the rate card.** The boundary you remembered is
real and enforced by a test: `billing` reads **kernel and platform only**, and `billing -> core/books`
is recorded as "not settled by any decision, so the most restrictive reading is encoded". Three
billing files already needed an allowlist entry to reach the payment rail.

**Your "reuse the document, do not reuse the plumbing" splits cleanly, file by file.** Liftable as-is,
by import: the logo box (it draws whatever context it is given, so a Darify context gives Darify's
logo), the footer, the statement header, the money and date helpers, and **the whole rasteriser** —
it knows nothing about what it prints. Liftable as layout, by copying markup: the page shell, header,
number banner, table frame, rows, totals, payment history and instructions. **Coupled and not
liftable:** everything that reads a tenant, a unit's building, rent and utility arithmetic, billing
periods, and the branding hook — *which would print the client's logo on our invoice*, breaking your
rule 1.

**Numbering: the mechanism copies, the module cannot be used.** `document-numbering.ts` is books, and
it is keyed per company. A platform counter with no `companyId`, unique on `(kind, period)`, makes
"never shared with any company's" **structural** — two different collections. About 60 lines.

**The receipt exists three times over, all company-side**, and splits the same way. What the platform
has for your four fields today: amount yes, method only as MANUAL/WAAFIPAY/OTHER, date only as a
server-set `completedAt`, and **nothing at all for the invoice it settles or a receipt number**.

**And mark-paid is still the "Record payment" lie, in our own billing.** `POST
.../payments/:paymentId/mark-paid` does an unconditional update to PAID with no status guard, accepts
**no amount, no method and no date**, ignores the company id in its own URL, and then extends the
membership — so **calling it twice appends a second membership period**, and it will flip a FAILED or
CANCELLED payment to PAID. None of it is in a transaction. Replacing it is in the 2h30 above.

**What is blocked:** building is not; **raising a real invoice is.** The rate card is not built —
plan versions have no per-product price, nothing reads entitlements, and the seed still writes
Starter/Professional/Enterprise at $99/$199/$399. An invoice raised today would be priced from the
tiers you have ruled must be replaced, **and a numbered invoice cannot be quietly unissued.** So
either the rate card goes first (~45 h together) or the Raise button stays off until it lands.

**The risk at 70%:** every document in this system is drawn in a browser tab — there is no
server-side renderer. The estimate covers a person opening the invoice and pressing Download, which
is all your ruling asks. If "issue" ever means *we e-mail it monthly*, there is nothing to render it
with, and that is days plus a second copy of the layout to keep in step.

---

## What I did rather than measured

### The allowance was two numbers, not two doors to one number

Your item 2 asked whether the company edit form writes it directly. **It does — on create and on
update — and both writes are gone.** Sending the field is now refused by a sentence naming the
override route, and a test asserts that route is really mounted rather than trusting it was when the
sentence was written.

**But taking the write away uncovered worse, and this is the part worth your attention.** What a
company is **billed** read the plan's included count plus its live `extra_buildings` grants — your
model, already right. What a company was **allowed** read the plan's count alone and **never an
override at all**. So a grant of three buildings, with its reason and its date and the name of
whoever gave it, **moved the bill and not the limit**: the company was charged as though it had eight
included and refused the sixth building.

**The door that asks for a reason was the door that did nothing** — which is exactly why
`maxBuildings` on the Company stayed the only thing that worked, and why taking its write away
without this would have left your staff no way at all to widen an allowance.

I proved it by running both functions on the same company before changing either: **the bill said 8,
the limit said 5.** The summing and its clamp now live in one place and both read it, and the
database-backed read filters by the same liveness test the bill uses. Ten plants, ten red — and two
of them reddened nothing at first, both now covered: one clamp was unreachable, and **nothing
exercised the database-backed read, so a revoked grant widening a company's allowance would have
passed unnoticed.**

### The money lane: the kept part, verified against independent arithmetic

The kept-part ruling and its five review fixes are committed. The severe one was mine and new:
cancelling an already-refunded payment swept the owner's kept rows while leaving the kept journal
entry standing — books 630, statement 0.

**The golden master moved exactly as the reviewer predicted it would**, and he worked that out from
the seed without running anything: **140 kept → owner 126, fee 14, nothing to Other Income**, two
journal lines becoming three. That is what the run produced, to the cent, with `140 = 126 + 14`
balancing. Ten files differ; eight are his list, and the two he did not predict are both mechanical
consequences of the two new ledger rows shifting creation ordinals — one file where only id labels
move and no figure does. **Your intent line is changed**: *"the 140 kept is Other Income"* now reads
*"the 140 kept is the Owner's money less the fee on it"*.

**I have not recorded the new hashes yet, and the reason is the next item.**

### The golden master was not hermetic, and my own .env proved it

The `.env` I wrote so you could test the app by hand sets `PORT=5055`. One recorded output builds a
webhook hint as `http://localhost:${process.env.PORT || 3000}` — so **the golden master's
`waafipay.json` changed because of my local port**, and the hash I was about to record as the
expectation would have **baked one developer's laptop into the baseline**. A baseline that moves with
whoever runs it is not a baseline. PORT is now pinned in the gate, with the reason, and the run is
going again before anything is recorded.

### One flaky gate test, named rather than waved away

The PM reservation concurrency test ("two reservations of one Unit at the same instant") failed once
in the gate and then **passed 14/14 three times in isolation** on the same commit. Not my change.
But a gate that fails at random trains people to re-run until green, which is the exact habit
`land.sh` was built to remove — so it is on the list rather than forgotten.

---

## What I need from you

1. **The reservation:** the 4–5 day link with no payment on it, or the 10–14 day version?
2. **Link life and the release rule** — the two you said were yours when the number arrived.
3. **Darify's palette:** what replaces gold's three jobs, what the rail becomes, and dark mode.
4. **May a unit in an association hold no share?** (zero quota)
5. **Does the payroll gate take Staff and Designations, or only the money six?** And: refuse to
   switch off while advances are outstanding, or pm-style reads-pass?
6. **Rate card before the platform invoice (~45 h together), or build the invoice and leave Raise
   off?**
7. **Still open from the kept-part review:** a FIXED management fee scales to a third answer that is
   neither today's code nor ADR-046; and the supplier's share of a kept utility payment is still
   booked as our client's income.
