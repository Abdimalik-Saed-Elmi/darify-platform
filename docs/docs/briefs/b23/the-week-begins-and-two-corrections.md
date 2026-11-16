# The week begins: the subagent answer, four tracks, and two things I told you that were wrong

**Who built what, and on which model** — the line you asked for, from now on in every report:

| Phase | Built by | Reviewed by | Model |
|---|---|---|---|
| The fifth ruling (service charges) | me, the orchestrator | **nobody yet** — review queued | Opus 5 |
| Ledger review of last night's money | a ledger agent that had not written it | — (it is the review) | Opus |
| Track A, the commercial measurement | one subagent | nobody | Fable 5.2 |
| Track B, the un-record list | one subagent | nobody | Fable 5.2 |
| Track D, the association walk | one subagent | nobody | Fable 5.2 |
| The fixes to the money below | me | **a ledger agent, before they land** | Opus 5 |

---

## 1. The answer to your question

**No. I had not been using them.** Every file, gate and commit of the 35 hours I landed overnight
was mine, written and reviewed by the same hands — including four money paths: the plan versions,
the overrides, the billing arithmetic and the dashboard's money block.

Not because subagents cost more than they save here. Because the work was a serial chain behind one
run-slot lock, a queue felt natural, and I let that carry into the part where it is not an excuse:
**your rule that money code is reviewed by an agent that did not write it, I broke four times.**

**It cost something within the hour of fixing it.** Four agents started this afternoon; three of
them found things I had read past in my own work.

## 2. Two statements I gave you last night that were wrong

### "A price change leaves every existing company's bill exactly where it was"

**True of the calculation. False of the only code that charges anybody.**

The two live routes that raise a subscription charge —
`POST /global/companies/:id/subscription-payment` and the WaafiPay one — read
`company.currentPlan.monthlyPrice`, **the exact row a re-price overwrites**, and read no pinned
version, no override and no `computeBilling`. The reviewer proved it: a company pinned at 100 with a
50% discount, plan re-priced to 200 — the company's own screen says **50**, the payment created says
**200**, and on the WaafiPay route that is money requested from the client.

Nobody is being charged by them today (no screen calls either route), which is luck, not design. I
verified both lines myself before writing this.

### "`maxUnits`: counted by nothing, shown nowhere"

**True of pricing. False of what a client can do.** `checkPlanLimit("units")` enforces it, and the
seeded Starter plan carries **20**. So a seeded Starter company hits a 20-flat wall — against your
ruling that units are free and are never counted — and because the Plans screen no longer writes
that field, **there is no screen that could lift it.** I verified it myself.

## 3. What the ledger review found, in total

**Ten defects and six smaller ones**, in money I wrote and reviewed myself. Beyond the two above:

- **Every seeded company is unpinned**, so a price change moves its bill — the seeder creates a v1
  row and then does not use it. No backfill exists for plans older than last night.
- **A renewal re-pins to today's price.** Not a person, no reason, no date — the month rolling over
  or a payment landing does it.
- **The dashboard and a company's own screen disagree** two ways: they pick a different membership
  when a plan assignment is backdated, and the dashboard filters revoked overrides **in the
  database** — which is the exact thing I wrote a twelve-line warning against in the other file, and
  then did here.
- **"Last month's revenue" was not last month's**: it used today's overrides and buildings, so a
  discount granted this month reported a fall in revenue as no change at all.
- **A negative `extra_buildings` override** billed a company for four buildings it did not have and
  printed its allowance as `-1` — the sentinel every other reader takes as "unlimited".
- **`movePlanVersion` kept no record of what it moved from**, so after the one deliberate move, what
  the company used to pay was unrecoverable.

It also said plainly what was **right**: no part of platform billing touches a company's books or
chart of accounts, and that is machine-enforced; `cancelInvoice` refuses before any write and the
reason reaches the reversal. And it named **four of my tests that pass with the rule broken** — the
most useful sentence in the report.

## 4. The three tracks, run at the same time rather than as a queue

**Track A — the commercial measurement: 44h15 counted** (module price 10h45 · add-ons 14h ·
invoicing with lines 19h30), about 23h if halved. Last night's versioning saves roughly 6h, and an
add-on needs no new model — it is an Entitlement row.

**And a blocker I verified myself, because your whole commercial model rests on it: Property
Management cannot be switched off.** `switched: false` in the catalogue, `setEntitlement` refuses
the capability by name (ADR-027), and **zero** of the 448 PM admin routes carry a module gate. An
association-only company would still see all of Property Management. Two to four days, the agent's
estimate rather than a count, and outside all three of its numbers.

Two smaller things from it: **"messaging" as an add-on contradicts your own rule that Communication
is core**, and promo codes are a second way to discount, against your rule 4.

**Track B — the un-record list: 119 record types** — 45 correctable, 34 withdrawable (18 with a
required reason), 40 neither, of which it judges 19 to be gaps. Worst: **`deletePayroll` cancels and
hides a payroll run with no status check**, so a *paid* run can be deleted while its cash and journal
entries stay, nothing is reversed, no reason is taken, and its payslips vanish from the list. I read
that handler: there is indeed no status check. Next worst: owner top-up and payout have no way back
at all.

**Track D — the association walk: 41 gaps, 6 blocking.** Non-levy money cannot be recorded at all
(32–40h, and it is the specification's own release gate); an existing association cannot be brought
in because its bank must start at exactly zero (16–24h); reminders have an API and no button (3h).

**And one gap in my own work from last night, which is the clearest answer to your question:** an
association report living under *Reports* rather than *Associations* sat outside item 1's module
guard, so a company without the module would have been turned away from every association screen
except that one. Your ruling names reports explicitly. Fixed.

## 5. The fifth ruling, built

`recordUtilityCharge` refuses outside Property Management, judged on the days of the charge's own
period and never on today — ruling C's shape, ruling C's sentence. **No running-lease exception**,
because you did not grant one, and a test says so rather than leaving the absence to be read as an
oversight. Seven cases; the one that matters: for a unit whose role ended on 1 October, an October
charge is refused and a September one is allowed, both entered today.

The order — role first, before anything about the charge is worked out — came from a failing test,
not from foresight: a unit outside the role whose building had no in-house provider was being told
"no provider is set up" instead of the true reason.

**This was the last unguarded money writer on the pinned list**, and its entry now names its guard.
