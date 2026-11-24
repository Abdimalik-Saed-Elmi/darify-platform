# Phase 5 — the trading profit and loss: the design, for your ruling

Your words: *"Buy at 100, sell at 120. **It is the main business and the system does not recognise
it**, which is why $52,000 sits in 'Owed to Sellers' looking like a debt. Design and cost, not the
build: bring me a design I can rule on, with its measured cost, and the three or four questions you
cannot answer without me."*

Surveyed from the code on 15 November 2026. **Nothing is built.** Section 1 is what is true today,
measured; section 2 is what I propose; section 3 is the cost; section 4 is the four questions.

---

## 1. What the system does with a sale today — measured, and it is worse than "no profit line"

A sale lives in `Deal` (`sales_deals`). It carries `offerPriceMinor`, `agreedPriceMinor` and
`depositMinor`, and walks `OFFER -> RESERVATION -> CLOSING -> CLOSED`.

**Only the deposit ever reaches the books.** Every posting the sales side can make is in one file
(`src/areas/sales/deal-posting-plans.ts`), and here is all of it:

| Transition | What is posted |
|---|---|
| OFFER -> RESERVATION | Dr Cash & Bank / Cr **Buyer Deposits Held** (2050) |
| -> WITHDRAWN / FALLEN_THROUGH | Dr Buyer Deposits Held / Cr Cash & Bank (the refund) |
| -> FORFEITED | Dr Buyer Deposits Held / Cr **Owed to Sellers** (2060) |
| CLOSING -> **CLOSED** | Dr Buyer Deposits Held / Cr **Owed to Sellers** |

So at the moment a sale **closes** — the title chain is written, the buyer is the new owner, the keys
change hands — the books record one thing: *the deposit stopped being the buyer's and became the
seller's.* And then:

- **The rest of the price is recorded nowhere.** Agreed at 120, deposit 25: the 95 the buyer still
  owes is not a receivable, the cash is not expected, and when it arrives there is nothing for it to
  settle. `agreedPriceMinor` is stored on the deal and never posted.
- **There is no cost of anything.** I searched `src` and the schema: there is **no purchase price,
  no acquisition cost, no carrying amount** on a unit, anywhere. The 100 the company paid is not in
  the system.
- **No revenue account can be reached from a sale.** The file says so in its own words: *"No plan
  here can credit an income account."*
- **When the company is itself the seller, "Owed to Sellers" is money the company owes itself.**
  This is the Dayax case you know — ten flats of one building that the company owns, title chain
  "the prior owner, then the Company" (brief 16 P3-A). The close credits Owed to Sellers whoever the
  seller is; nothing asks whether the seller is the company. **That is your $52,000.** It is not a
  bug in one place; it is the only treatment the sales side has.
- **A commission is not recorded either.** When the company sells somebody else's unit, its fee
  reaches no account. The only "commission" in the codebase is five hard-coded numbers in a
  platform settings stub (`SettingsController.ts:18`) with no model, no screen and no posting.

**What this means for the accounts you read.** The money from a sale makes the balance sheet longer
and the profit and loss unchanged: cash up, a liability up by the same amount. A year of trading
shows a company with more cash and more debt, and **no sales, no cost of sales and no profit.** The
P&L's gross-profit line exists but it is the shop's: `financial-statements.ts` computes cost of sales
from exactly one account key, `COST_OF_SHOP_SALES`.

## 2. What I propose — the shop's shape, at property scale

**The pattern already exists in this system and is proven by the golden master.** The shop buys
stock at a cost, holds it as an asset (`Stock – Shop`, 1210), sells it (`Shop Sales`, 4400) and
charges the batch cost to `Cost of Shop Sales` (5000). The P&L shows all three and a gross profit.
Property trading is the same three lines with bigger numbers and a longer holding period. I am not
proposing a new accounting idea; I am proposing to stop treating the main business as a cash
transfer.

### 2a. Three new accounts, created on first use

| Account | Kind | Code | What fills it |
|---|---|---|---|
| **Property Inventory** | ASSET | 1220 | a unit the company holds to sell, at what it cost |
| **Property Sales** | REVENUE | 4500 | the agreed price of a unit the company sold |
| **Cost of Property Sold** | EXPENSE | 5050 | the cost of that unit, released from inventory |

They follow `sales-deposit-accounts.ts` exactly: created per company **on first use**, with their own
unique keys, **not** added to `DEFAULT_CHART`. That is deliberate and it is the cheap part — a
company that never sells never sees them, every existing company's chart is untouched, and **the
golden master does not move**.

### 2b. The cost has to come from somewhere: a purchase

A new record, `PropertyPurchase`: the unit, who it was bought from (a core Person), the date, the
price, and the Cash & Bank account it was paid from (or that it is still owed from). It posts:

```
Dr Property Inventory        the price
  Cr Cash & Bank             paid now
  (or Cr Owed to Sellers     bought on terms, which is what that account is actually for)
```

The unit's `SalesInventoryItem` row — the role table that already says "this unit is in the
company's sales inventory from this date to that" — is what the purchase attaches to. It exists; it
simply carries no money today.

### 2c. The close, when the company is the seller

```
Dr Buyer Deposits Held       the deposit already held
Dr Buyer Receivable          the balance of the agreed price      <- new, and the gap today
  Cr Property Sales          the agreed price

Dr Cost of Property Sold     what the unit cost
  Cr Property Inventory      the same
```

and each later instalment: `Dr Cash & Bank / Cr Buyer Receivable`. The profit, 20, appears where you
would look for it: Property sales 120, Cost of property sold 100, **gross profit 20**.

### 2d. The close, when the seller is somebody else

**Unchanged.** The buyer's deposit is the seller's money and the company is holding it; Owed to
Sellers is the right account and the postings above do not apply. What is missing in that case is the
company's **commission**, which is a separate piece of work and which I have not designed here
because it needs its own ruling (it is question 4).

### 2e. The profit and loss gains one block

Beside the shop's: **Property sales / Cost of property sold / Gross profit on property**. One
predicate in `financial-statements.ts` (`isCostOfSales`) learns the second key, and one block is
added to the statement's shape. The dashboard's money row would then be able to show a trading
figure, but I am not proposing that here — your interface rulings come first.

## 3. The cost, measured against work already done on this branch

| Piece | Estimate | Basis |
|---|---|---|
| The three accounts, created on first use | **1 hour** | `sales-deposit-accounts.ts` is 60 lines and does exactly this for two accounts |
| `PropertyPurchase`: model, service, posting, tests | **1 day** | the shop's Stock In is the same shape: a record, one journal, a guard, 15-20 tests |
| An opening inventory value for units already owned | **0.5 day** | the books already have an Opening Balances path at the Books Start Date |
| The close's two new journals + the buyer receivable | **1 day** | the deposit plans are the skeleton; the new part is the receivable and its instalments |
| The P&L block and the statement tests | **0.5 day** | one predicate, one block, and the statement suite pins both |
| Screens: a purchase form, the price on the close, the trading block in Reports | **1.5 days** | existing table and form patterns, no new component |
| The gate on this branch (suites, live Mongo, golden master) | **35 minutes, measured** | the last five landings |
| **Total** | **~4.5 to 5 days** | and **no money path already ruled on is touched**: rent, fees, schedules and owner ledger are untouched |

**What the estimate does not include**, deliberately: instalment *schedules* for a buyer (a rent
schedule for a sale), late-payment interest, repossession when a buyer defaults mid-instalments, and
any restatement of what is already in Owed to Sellers. Each of those is its own ruling and its own
cost, and three of them depend on question 1.

## 4. The four questions I cannot answer without you

**1. When is the profit earned?** A flat sold at 120 with 25 down and the rest over two years: does
the profit of 20 belong to the month the sale closed — the title moved, the keys changed hands — or
does it arrive as the buyer pays? This is the biggest decision on the page: it decides whether a
good year of selling on terms shows as a good year or as a slow trickle, and it decides whether a
buyer who walks away in month nine means reversing a profit you already read.
*My recommendation: at close.* The sale is done, the title moved, and the balance is a debt like any
other. It is also what the shop already does.

**2. Where does the cost of a unit come from — and what about the ones already owned?** Going
forward a purchase record is clear. But the flats the company owns now were bought before this
system existed. **Someone has to type one number per unit**, once. Is that number the price actually
paid (which the books should carry), or today's value (which they should not)? And who is allowed to
type it — platform staff, or the company's own administrator?

**3. A unit the company rents out and later sells: trading, or disposal?** Today every
company-owned unit is one kind of thing. A flat bought to sell and a flat bought to let are the same
row in the same table. If a let flat is sold, is that **Property sales / Cost of property sold** like
any other trade, or a **disposal** with one gain-or-loss line? The accounts differ, and so does what
the P&L looks like in a year when the company sells a building it had been letting for a decade.

**4. The $52,000 that is already in Owed to Sellers — and the commission.** Two halves of one
ruling: (a) do we **restate** it (correcting entries on their own dates, each with its reason, the
pattern the books already use) or leave the history alone and apply the new treatment only to deals
closed after your ruling? (b) When the company sells somebody else's flat, its commission reaches no
account today. Should this phase include it, or is it a fifth piece of work?

---

**Nothing is built and nothing will be until you have ruled on these four.** The design above is
mine; the ruling is yours. If you want it smaller, question 1 answered "at close" plus question 2
answered "the price paid, typed by the company's administrator" is enough for me to build sections
2a to 2c and leave 2d and the commission for later.
