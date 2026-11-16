# Platform plan — the owner's answers, 16 November 2026

**Four of the five questions at the end of this plan are answered. They change
section 7's order and add one phase that was explicitly out an hour ago.**

| Question | Answer |
|---|---|
| Do we invoice companies inside the system? | **Inside the platform** |
| Trial | **14 days** |
| Staff logins | **Unlimited on every plan** |
| Who creates a company | **Platform staff only** |

---

## 1. Billing moves from "out of scope" into the plan

I wrote that taking money was out. **It is back in, as invoicing — not as
collecting.** Darify raises the subscription invoice to each company and records
what they paid. **No card payments, no gateway, no automatic collection.** Money
arrives the way it already arrives, and somebody records it.

What that means, concretely:

- **A subscription invoice per company per month**, from their plan: the plan's
  price, plus extra buildings over the allowance at the plan's per-building rate,
  minus any override discount, with the period it covers.
- **A payment recorded against it**, and an outstanding figure that is real.
- **Three states a platform person can see at a glance**: paid, due, overdue.
- **The platform dashboard's money figures stop being estimates.** Recurring
  revenue, invoiced, collected, outstanding — all four now have a source.

**Two rules on how it is built**, because this is the trap in it:

1. **The platform's billing is not the companies' accounting.** Do not post it
   through the company ledger, the chart of accounts or anything a company can
   see. A company's books are theirs; our invoice to them is ours. If you find
   yourself reusing the books engine for this, stop and tell me.
2. **The building count on an invoice is the count at the moment it was raised,
   stored on the invoice.** Not recalculated later. A company that adds a
   building in March must not silently change what February says.

## 2. The trial: 14 days

Every new company starts on a **14-day trial**, and **the trial has an end date
that something acts on.** A trial nobody notices ending is a client lost in
silence, which is why the platform dashboard lists trials by end date, soonest
first.

**What happens at the end is mine to rule and I am ruling it now:** nothing is
switched off automatically. The trial ending puts the company at the top of the
platform dashboard, and a person decides. **No automatic cut-off** — the first
time this product takes a working company's screens away by itself, we will
deserve what follows.

## 3. Staff logins: unlimited, on every plan

No counting, no limit, no per-login price. **The reason is not generosity.** A
client who has paid for three logins and has five staff gives three people one
password between them. From that moment the audit trail is a lie: every row says
a person who was not there did it. **We sell trust in a record. We do not sell it
cheaply enough to break it over a login.**

So: buildings are the only thing counted for money. Units are free. Logins are
free.

## 4. Sign-up: platform staff only

Confirmed, and it is what is already built. Public self sign-up stays out —
revisit when plans exist and billing works, not before. The Phase 6 question is
closed.

---

## 5. The revised order of work

| # | What | Note |
|---|---|---|
| 1 | **Off means gone** | Unchanged. It is in front of a paying client today |
| 2 | **Plans as data, with the Plans screen** | Now also carries the per-building rate and the 14-day trial default |
| 3 | **Overrides, with reason and date** | Discount, extra buildings, trial end |
| 4 | **The wizard cut to four steps** | Company · Plan · Administrator · Review |
| 5 | **Subscription invoicing** | **New.** Invoice, payment, three states. Not a gateway |
| 6 | **The platform dashboard** | Now reads real money from item 5 |
| 7 | **Module switch audit with a required reason** | Small, closes the "no reason" rows |

**Measure 1 to 5 before building any of them**, in sites and screens. **Item 5 is
the one I expect to be larger than it looks** — if its number is big, it goes
after 6 and the dashboard shows what it can until then.

---

## 6. The one question still open: the plans themselves

Names, prices, and buildings included. I will give those. **Do not invent
them, and do not block on them** — items 1 to 5 are all about the shape, and the
shape does not change when the numbers arrive.

Build the Plans screen so that **a plan with no price and no allowance is a valid
draft that cannot be assigned to a company.** Then the numbers are a morning's
typing, not a migration.

---

*The original plan continues below, unchanged except where the answers above override it.*

---

# The platform side — the plan

Owner's plan, 16 November 2026. The company side of Sukaan is nearly finished.
**This is the other half, and it is the half that earns money.** We have never
spent a session on it, and it shows.

---

## 1. What the platform side is actually for

Today it is a list of companies with two switches. It should answer four
questions, every morning, without anyone opening a database:

1. **Money** — what are we owed this month, what came in, what is overdue.
2. **Growth** — who joined, who left, who is in a trial that ends this week.
3. **Health** — what is failing, for whom, right now.
4. **Opportunity** — who is about to outgrow what they pay for.

The fourth is the one nobody builds and the one that pays for the rest. A
company at nine buildings on a five-building plan is a conversation we should be
having, and today nothing tells us.

---

## 2. The model: Plan, Entitlement, Override

Everything below rests on three words. Get them straight once and the screens
follow.

**A Plan** is a named, priced bundle that exists **as data, not as code**:

| A plan carries | Example |
|---|---|
| Name | Starter · Growth · Enterprise |
| Price per month | $X |
| **Buildings included** | 5 |
| **Price per extra building** | $Y per building per month |
| Modules | Property Management · Association Management · Real Estate |
| Staff logins included | 3, or unlimited |

**Units are free, and they are never counted for money.** That is the owner's
ruling and it simplifies the whole model: a company with one building and 200
flats pays for one building. **Buildings are the only thing that is counted.**

**An Entitlement** is what one company actually has: its plan, its building
allowance, its modules, the date each began.

**An Override** is what we give this one company on top of their plan: a
discount, extra buildings, a module they did not buy, a trial end date. **It is
a record with a reason and a date, never an edited plan.** The day someone edits
the Growth plan to please one client, every other Growth client changes too.

---

## 3. Pricing lives on a screen, not in the code

Today a plan's limits are placeholders, and the registration wizard prints
**"Up to 5 building(s), -1 unit(s), -1 staff login(s)"** — a sentinel for
"unlimited" leaking onto a screen a client sees. That is a defect in its own
right: **no screen ever prints a negative number as a limit.** Unlimited is the
word "Unlimited".

So: **a Plans screen** on the platform side, where a plan is created, priced and
retired. Four rules on it:

1. **A plan in use cannot be deleted**, only retired — new companies cannot pick
   it, existing companies keep it.
2. **Changing a plan's price does not silently change what a company pays.** A
   price change creates a new version; existing companies stay on the version
   they joined on until somebody moves them, deliberately, with a date.
3. **Every plan shows how many companies are on it**, on the same screen. A plan
   nobody has chosen in six months is a pricing question.
4. **Discounts are overrides on a company, never a new secret plan.**

---

## 4. The module switch — and the fault the owner found

**Today, switching a module off saves it as "Read only": the records stay
viewable but cannot be changed.** On the company's screen the module is still
there, with a grey toggle and the words "Read only".

**That is wrong, and it is the fault to fix first.**

A company that does not have Association Management should not see Association
Management. Not greyed out, not read-only, not explained — **gone**: out of the
sidebar, off the dashboard, out of search, out of reports. A product that shows
you three doors and locks two of them is a product that reminds you twice a day
of what you did not buy.

**The ruling:**

- **Two states only, as far as a company is concerned: On and Off.**
- **Off means invisible.** Sidebar, dashboard, search, reports, quick actions,
  everything.
- **Off never deletes anything.** Every record stays exactly where it is, and
  switching the module back on brings it all back untouched, as if it had never
  been off. **Off is a curtain, not a fire.**
- **"Read only" is withdrawn as a company-facing state.** It was a reasonable
  idea — a wind-down after a contract ends — but as built it is a permanent
  half-state that costs the company clarity every day to serve a situation that
  happens once.
- **If a company needs their data from a module they have switched off**,
  platform staff export it for them. That is one named task on our side, not a
  permanent state in their product.
- **The change is a record**: who switched it, when, and **why — a required
  sentence.** The audit on that screen already exists and today it says "no
  reason". A switch that turns off a third of someone's product and records "no
  reason" is not an audit.

---

## 5. Registering a company — what to cut and what to add

The wizard is five steps: Company details · Branding & docs · Plan ·
Administrator · Review.

**Cut "Business type".** Property management / Real estate / Developer, and
nothing in the system behaves differently because of it. **A field that changes
nothing teaches the person filling it in that fields do not matter.** Either it
selects the starting modules — in which case it is the Plan step under another
name — or it goes. It goes.

**Cut "Branding & docs" from registration.** A logo and legal documents are the
company's own, and they will have them on their own screen on day one. Asking
platform staff to collect them before the company exists is how a registration
stalls waiting for a file somebody has to e-mail.

**The Plan step becomes the heart of the wizard**, and it works:

- the plans as they exist in data, with their real prices and allowances;
- **buildings included**, and the price per extra building, in words a person can
  read out to a client;
- **an override, here, at the point of sale**: a discount, extra buildings, a
  trial end date — each with a reason, written down.

**So four steps: Company · Plan · Administrator · Review.** And the Review step
shows, in one paragraph in plain language, **what this company will pay and what
they will get** — because that is the sentence that will be repeated to the
client, and it should come from the system rather than from memory.

---

## 6. The platform dashboard, made advanced

In the order it should be read:

**Money, first.**
- Recurring revenue this month, and the change on last month.
- Invoiced, collected, outstanding — the platform's own three figures.
- Revenue by plan, so we can see which plan is the business.

**Companies.**
- Total, new this month, in trial, past due, switched off.
- **In trial, with the end date, soonest first.** A trial nobody notices ending
  is a client lost in silence.

**Opportunity — the one that pays for the rest.**
- **Companies over, or within one of, their building allowance**, with what they
  pay now and what the next plan would cost. That is the upsell list, and it
  writes itself.
- Companies that have added no building in 90 days — the other kind of
  conversation.

**Health.**
- Alarms, from the store ruling B gave two screens to — by company, newest first.
- Failed scheduled jobs, by company.
- **Companies with nobody signed in for 30 days.** A client who stopped using it
  cancels three months later; this is the only warning we get.

**Usage.**
- Buildings, units and logins per company against their allowance.
- The biggest companies by buildings — who we cannot afford to lose.

Every figure on that screen is a number we already hold. **None of this needs new
data; it needs the questions asked.**

---

## 7. The order of the work

| # | What | Why first |
|---|---|---|
| 1 | **Off means gone** | It is a fault in front of a paying client today |
| 2 | **Plans as data, with the Plans screen** | Everything else rests on it, and the `-1` on a client's screen goes with it |
| 3 | **Overrides, with reason and date** | Cannot sell without discounts |
| 4 | **The wizard cut to four steps, Plan working** | The first thing platform staff touch |
| 5 | **The platform dashboard** | It is a read over data that already exists |
| 6 | **Module switch audit with a required reason** | Small, and it closes the "no reason" rows |

**Measure each one before building it**, in sites and screens, and bring me the
numbers. I would rather cut the sixth than find out on Friday that the second was
three days.

---

## 8. What is out of this plan, and stays out

- **Taking money.** No card payments, no gateway, no automatic collection from
  companies. We invoice them; how we collect is a business decision I have not
  made.
- **Public self-service sign-up.** Still the open question from Phase 6 — and now
  it is bigger, because a public sign-up needs a plan to charge for. **Platform
  staff create companies.** Revisit when the plans exist.
- **Multi-currency pricing.** One currency per plan until someone asks.
- **Per-module pricing.** A module is in a plan or it is not. Pricing each module
  separately doubles every screen above and sells nothing more.

---

## 9. The questions only the owner can answer

I will not invent these, and the plan cannot be finished without them.

1. **The plans themselves**: how many, their names, their prices, and how many
   buildings each includes.
2. **The price of an extra building**, per month.
3. **Is there a trial**, and how long?
4. **Do we invoice companies inside Sukaan**, or outside it? If inside, that is
   its own piece of work and it is not in section 7.
5. **Staff logins**: counted and limited, or unlimited on every plan? *(My
   recommendation: unlimited. Counting logins makes a client share one password,
   which costs us the audit trail — the thing that makes the system trustworthy.)*
