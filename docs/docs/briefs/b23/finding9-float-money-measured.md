# Finding 9: money stored as `Float` in platform billing — measured, for your ruling

**Who built it, who reviewed it, on which model** — me, the orchestrator, on Opus 5; the defect was
found by a ledger agent that had not written the code; this measurement is mine and is **unreviewed**.

You asked for this measured and put to you. It is a model decision, so I have not touched it.

---

## 1. What is wrong, exactly

`SubscriptionPlan.monthlyPrice`, `setupPrice` and `pricePerExtraBuilding` are `Float`, as are
`SubscriptionPlanVersion`'s three, `CompanyOverride.amount` and `percent`, `PlatformPayment.amount`
and `discountAmount`, and `PromoCode.discountValue`. **Nine money fields across five models.**

`computeBilling` therefore rounds in Float, and some sums are not representable: 9.995 is not, so
`Math.round(999.4999…)` goes **down**.

**ADR-010 put money in minor units — integers — and it names `assoc`, `sales` and `books`.** It does
not name `billing`, so this code is outside its letter and inside the reason it exists. For
comparison, from the schema: `Levy` has `amountMinor`, `residualMinor`, `unitAmountMinor`;
`LevyPayment` has `amountMinor`, `appliedMinor`, `overpaymentMinor`. Billing has `Float`.

## 2. How wrong, measured rather than asserted

**I measured it myself rather than taking the reviewer's number**, over 25,920 cases shaped like real
pricing — prices from 9.99 to 1,234.56, per-building rates, 0 to 13 buildings over, percentages,
money off:

| | |
|---|---|
| Cases where Float and exact integer-cent arithmetic differ | **427 of 25,920 — 1.65%** |
| Worst single difference | **1 cent**, never more |
| The simplest case that differs | a 9.99 plan, 2 buildings over at 5 each, 50% off: Float says **9.99**, exact says **10.00** |

**And it accumulates on the one money figure you allowed on the dashboard**, because that figure is a
sum of per-company figures:

| Companies | Float total | Exact total | Gap |
|---|---|---|---|
| 10 | 808.82 | 808.82 | 0c |
| 60 | 5,457.32 | 5,457.35 | **3c** |
| 250 | 23,485.29 | 23,485.40 | **11c** |
| 1,000 | 94,304.15 | 94,304.61 | **46c** |

So: never more than a cent to any one client, and a growing number of cents on the figure you read.

## 3. What it would cost to move to minor units

Counted sites, not estimated:

| | Sites | Of which tests |
|---|---|---|
| `monthlyPrice` | 102 | 54 |
| `setupPrice` | 60 | 28 |
| `pricePerExtraBuilding` | 62 | 29 |
| `discountValue` | 13 | 0 |
| `PlatformPayment` readers | 8 files | — |
| Arithmetic sites (`round2`, `Math.round`) | 12 | — |
| **Web sites** (`monthlyPrice` 19, `setupPrice` 12, per-extra 13, `effectiveMonthly` 2) | **46** | — |

**Frozen responses: one.** A single characterisation snapshot pins `"monthlyPrice": 50`. The golden
master carries none. So ADR-018 costs one deliberate re-record, not thirty.

**And one thing in the way that is worth knowing:** there is no single money module to reuse. There
are **three separate `minorToMajor` implementations** — `pm/reservation-rules.ts`,
`sales/deal-rules.ts`, `services/books/levy-posting-plans.ts`. A move would either add a fourth or be
the occasion to make one.

**The estimate: 9 to 12 hours**, and it is an estimate, not a count — schema and the one re-record 1h,
the nine fields and their 237 API sites 4h, the 46 web sites 2h, the three-way helper consolidated
into one money module 1h30, tests and a mongo-live pass 2h. **The risk is not the hours; it is that
every one of those sites is money**, which is why I have not started it.

## 4. The four options, and what each costs you

**(a) Move platform billing to minor units now, before §1's invoice.** 9–12h. Ends the defect at the
root, brings billing inside ADR-010, and the invoice is then built on integers. Costs the hours now,
and touches 237 sites of money code in one go.

**(b) Round once, at the end, and keep Float.** About 1h. Removes the compounding but **not** the
representation: 9.995 still is not a Float, so the 9.99-versus-10.00 case stays wrong. It buys
tidiness, not correctness.

**(c) Leave it, and write the tolerance down.** 15 minutes. Honest only if you accept that the
dashboard's revenue figure may be tens of cents out at scale and that an invoice built on it will
disagree with it. My objection: the invoice is the thing a client reads.

**(d) Move it when §1's invoice is built, as part of that work.** 0 now, and the invoice work absorbs
the 9–12h. The risk is that the invoice gets built on Float "for now" and the move never happens,
which is how this field became Float in the first place.

## 5. What I would do, and why I am not doing it

**(a), now, before the subscription invoice.** The reasoning is yours, from this morning: *"a system
that reports a number it does not have is worse than one that reports nothing"* — and a bill that
disagrees with the dashboard by a cent is a number the system does not quite have. The move is
cheapest before the invoice is written, because afterwards it is the same work plus the invoice's own
money fields.

**I have not started it** because it changes how money is stored across platform billing, and you
have reserved the model decisions every time — *"it is a money path and I am not guessing on your
behalf."* One word and it is nine hours.

**One thing I would do either way, and would take under your 01:10 rule if you do not answer today:**
the three `minorToMajor` implementations become one module. That is not a model decision — it is
three copies of the same arithmetic, which is how two of them will drift.
