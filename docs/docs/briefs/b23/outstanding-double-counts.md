# The service provider's Outstanding is a triangular over-count

Found while verifying the new utility guide's findings rather than relaying them. **Verified at the
source, twice, and the arithmetic is reproduced below.** Nothing has been changed: this is a money
figure, so it belongs in the money lane with a reviewer who did not write it.

---

## The two halves

**A new bill's total already contains the unit's earlier unpaid debt.**
`src/services/utility/utility-bill.service.ts:12`

```ts
const totalAmount = Math.round((usageCost + previousBalance) * 100) / 100;
```

and `previousBalance` comes from `getUnitPreviousBalance(...)` when the caller does not supply one
(`UtilityBillController.ts:149`). So each bill is a running statement, not a period charge. That is a
reasonable design — a tenant should see one figure to pay.

**And Outstanding sums those totals.** `src/controller/utility/UtilityPortalController.ts:100,104`

```ts
if (row.status === UtilityBillStatus.DRAFT) stats.outstandingAmount += row._sum.totalAmount ?? 0;
if (row.status === UtilityBillStatus.SENT)  stats.outstandingAmount += row._sum.totalAmount ?? 0;
```

Both halves are defensible alone. Together they count the same debt once for every period it has
been unpaid.

---

## What it reports, against what is owed

One unit, 100 of usage a month, nothing paid:

| period | usage | previous balance | the bill's total |
|---|---|---|---|
| month 1 | 100 | 0 | **100** |
| month 2 | 100 | 100 | **200** |
| month 3 | 100 | 200 | **300** |

The unit owes **300**. Outstanding reports **100 + 200 + 300 = 600**.

It is not a fixed factor — it is **triangular**. For `n` unpaid periods of equal usage `u`, the debt
is `n·u` and Outstanding reports `u·n(n+1)/2`:

| unpaid periods | owed | reported | over by |
|---|---|---|---|
| 1 | 100 | 100 | — |
| 2 | 200 | 300 | 1.5× |
| 3 | 300 | 600 | 2× |
| 5 | 500 | 1,500 | 3× |
| 12 | 1,200 | 7,800 | 6.5× |

**A provider with a year of arrears on one unit is shown six and a half times what it is owed.** The
worse the arrears, the worse the error — so it is least accurate exactly when somebody is relying on
it.

The same `totalAmount` sum feeds `stats.totalAmount` (line 106), and the guide reports the figure
appears on the dashboard, the Bills list and the Units screen's "Total due", so the three agree with
each other and all three are wrong together. **Nothing contradicts it on screen**, which is why it
would not be noticed.

---

## What the right figure is

Per unit, the **latest unpaid bill's total** — because it already rolls up every earlier unpaid
period. Across units, the sum of those. Not the sum of all unpaid bills.

Two things to settle before building it, and neither is mine to settle:

1. **A unit with a draft and a sent bill for the same period.** Nothing stops two bills for one unit
   and period (the guide records that as its own finding), so "latest" has to be defined — by
   `periodEnd`, by `createdAt`, or by refusing the duplicate at the door, which would be the better
   fix of the two.
2. **Whether the running-statement design stays.** If a bill is meant to be a period charge rather
   than a statement, the fix is at the other end — stop folding `previousBalance` into
   `totalAmount` — and that changes what a tenant is shown on every bill. That is a bigger decision
   than the figure.

---

## Why it was not fixed tonight

It is a money figure, and his standing rule is one money change at a time, reviewed by somebody who
did not write it. The money lane already holds the charge path, minor units, deposits out of income
and the fourteen posting sites. This is measured, reproduced and queued behind them rather than
slipped in beside them — and it needs one of the two decisions above before any code is right.

**It is also not urgent in the way a wrong charge is urgent:** nothing here moves money or asks a
client for a figure. It is a number on a provider's screen. But it is wrong by a factor that grows
with arrears, and arrears is what the screen exists to show.
