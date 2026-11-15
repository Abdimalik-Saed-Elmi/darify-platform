# Usage & collections: the fifteen values, read from the code, for your ruling

Your plan, phase 7: *"**Usage & collections** — fifteen values, the largest thing on the dashboard I
have never ruled on. Send me the capture; I rule; you build."*

**The capture** is `docs/demo/dayax/run11-hamar-usage/05-usage-and-collections.png`, taken on the
landed build from Hamar Homes, All time. It reads:

| Tile | The big number | Billed | Collected | Outstanding | Bar |
|---|---|---|---|---|---|
| Electricity | 14,084 kWh | $5,633.60 | $4,598.80 | $1,034.80 | 82% collected |
| Water | 504 m³ | $756.00 | $631.50 | $124.50 | 84% collected |
| Waste management | 60 collections | $300.00 | $245.00 | $55.00 | 82% collected |

And this page is the reading of what each of those fifteen values **is**, taken from the code on
15 November 2026, so your ruling is about the real thing and not about a screenshot's labels.
**Nothing here is built or changed.**

## What is on the screen

Three tiles — **Electricity**, **Water**, **Waste management** — and five values in each:

| # | Value | What the code puts there |
|---|---|---|
| 1 | the big number | **Electricity:** KW. **Water:** m³ (the provider's own unit label). **Waste:** a **count of bills and charges**, not of collections performed |
| 2 | **Billed** | money |
| 3 | **Collected** | money |
| 4 | **Outstanding** | `max(0, billed − collected)` |
| 5 | **"n% collected"** | `collected ÷ billed`, capped at 100 |

Three tiles × five values = your fifteen.

## The four things I would want you to rule on

### 1. "Collected" means two opposite things, and they are added together

A utility provider is either **external** (somebody who bills us) or **in-house** (we are the
provider and bill tenants). The two are measured from different records:

- **external** → from Utility Bills. `billed` is what the supplier charged us; **`collected` is the
  part of those bills we have PAID** (status PAID).
- **in-house** → from Utility Charges on tenants' invoices. `billed` is what we charged them;
  **`collected` is the share of tenants' payments that reached that utility.**

And then `combineUsageByType` **adds the providers of the same type into one tile.** So a company
with an external electricity supplier *and* its own electricity meter sees one "Collected" figure
that is *money we paid out* plus *money we took in*. The same word, two directions, one total.

*My proposal: two lines, never one — "we owe" and "owed to us" — or one tile per provider. Yours to
rule.*

**The capture above cannot tell you whether it is happening there**, and neither can I from the
picture: one total is one total whichever way the money went. What is certain is that the tile
becomes untrue the day a company has both an external supplier and its own meter of the same
service — which is exactly what the internet work you are deciding would create.

### 2. The big number can count the same consumption twice

`quantity` adds the supplier's `unitsUsed` **and** our charges' `unitsUsed`. For a company that buys
300 KW and bills 300 KW on to tenants, the tile reads **600 KW**. Both numbers are true; their sum
is not a quantity of anything.

*My proposal: show what was **bought** and what was **billed on** as two figures, and never add
them.*

### 3. Waste is a count of pieces of paper

`quantity` for waste is "+1 per bill or charge", not the number of collections. A monthly bill for
eight collections counts as one. The tile's own word is "collections".

*My proposal: either count what the provider records (and then the number has to come from
somewhere), or rename it to what it is — "bills this period".*

### 4. Outstanding can never be negative, so an overpayment disappears

`max(0, billed − collected)`. If a tenant overpays, or a supplier's bill is cancelled after we paid
it, the tile reads zero and the excess is invisible. The books know about it; this screen does not.

*My proposal: show a credit when it is negative, in the colour the rest of the system uses for
money owed to somebody else.*

## What is **not** in question

- **The period.** All five values follow the dashboard's period filter, and "All time" means all
  time (there is no hidden month). This was fixed on your 11:10 ruling and is consistent here.
- **Who sees it.** The section is only shown unscoped — a manager filtered to their buildings does
  not see it, because a utility provider serves the whole company and the figure would not be
  theirs. That is already the behaviour and it matches your manager-dashboard ruling.

## Cost, if you rule as I proposed

| Item | Estimate |
|---|---|
| 1 — split "we owe" from "owed to us" (service + tile) | 0.5 day |
| 2 — bought vs billed-on as two figures | 0.5 day |
| 3 — waste: rename, or source a real count | 1 hour to rename; **not measured** if a real count has to come from the provider |
| 4 — show a credit | 1 hour |
| the gate after it | 35 minutes, measured |

**Nothing is built until you rule.** If you want only one of the four, take 1: it is the one where
the screen currently says something untrue.
