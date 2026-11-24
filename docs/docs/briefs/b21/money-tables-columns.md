# Backlog 9: the columns I would cut from the five money tables that scroll

**Nothing was cut.** This is the list he asked for, 15 November 2026, 08:50.

Measured twice: the sweep of 46 pages at 1366×900 (`harness/.sweep/findings.json`,
which records each table's width, its container, and which headers fall off the edge),
and a live pass through the running demo that measured every column's rendered width.
Column widths move with the data; the column **counts** do not.

## What the five tables cost today

| Screen | Columns | Table | Container | Over |
|---|---|---|---|---|
| **Service bills** `/financial/utility-charges` | 13 | 1418 | 1028 | **390** |
| Rent collection report `/reports/rent-collection` | 12 | 1336 | 1092 | 244 |
| Payments `/financial/payments` | 12 | 1240 | 1028 | 212 |
| Invoices `/financial/invoices` | 11 | 1225 | 1028 | 197 |
| Expenses `/financial/expenses` | 10 | 1081 | 1028 | 53 |
| *(Owner invoices)* | 9 | 1036 | 1028 | 8 |

## The one cut that fixes three of the five

**`Created` and `Updated` sit side by side on the money tables and measure 105px and
106px — 211px together.** That is more than the whole overflow on Payments (212) and on
Invoices (197). On a payment they read "2h ago" and "2h ago".

They come from one shared pair of helpers (`dataTableCreatedAtColumn` /
`dataTableUpdatedAtColumn`) used on about seventeen list screens, so this is a system
decision, not a per-table one. My reading: **they earn their place on a register** — when
was this tenant, unit or building record last touched — and almost never on a money
document, where the dates that matter are already columns of their own: Received, Due,
Period, Reading date. A receipt's created time *is* its received date, to the hour.

A second, smaller house-keeping fact: every one of these tables spends **48px before the
first piece of data** — a selection checkbox and a `#` row counter, 24px each.

## The cut list, table by table

### 1. Service bills — 13 columns, 390px over. Cut four.

Today: Period · Unit · Tenant · Service · Previous → Current · Consumption · Tariff ·
Amount · Invoice · Reading date · Created · Updated · Actions.

| Cut | Why | Where the fact still lives |
|---|---|---|
| **Created** | Row metadata on a money row | — |
| **Updated** | Row metadata, and never different from Created for a charge nobody edits | — |
| **Reading date** | It is "—" on every flat service, and on a metered one it is the same month the Period column already says | The charge's own row, and the meter-readings report |
| **Tariff** | It is `Amount ÷ Consumption`, and it is set on the provider, not here | The service provider screen, where it is edited |

13 → 9: Period · Unit · Tenant · Service · Previous → Current · Consumption · Amount ·
Invoice · Actions. By the sister tables' measured widths that is about 430px off a 390px
overflow — it fits, with room for the Tenant column to stop wrapping.

### 2. Rent collection report — 12 columns, 244px over. Cut three.

Today: # · Invoice (136) · Tenant & unit (190) · Period (93) · Rent (81) · Deposit (101) ·
Paid / Unpaid (103) · Method (120) · Status (95) · Due (104) · Actions (44).

| Cut | px | Why |
|---|---|---|
| **Method** | 120 | *How* it was paid is a payments fact. A collection report answers how much came in, not through which bank |
| **Deposit** | 101 | A rent collection report. The deposit is a different head and reads "—" on every row of it today |
| **Actions** | 44 | A report is a read. The Invoice number is already a link to the invoice |

265px saved against 244 over — it fits. **Keep Due**: a collection report without its due
date is a list of numbers.

### 3. Payments — 12 columns, 212px over. Cut two.

Today: ☐ · # · Receipt (136) · Tenant & unit (143) · Amount (102) · Method / Acct (148) ·
Owner account (126) · Status (95) · Received (110) · Created (105) · Updated (106) ·
Actions (112).

Cut **Created** and **Updated** — 211px against 212 over. Everything else on this row is
either money, who paid it, or how. Nothing else should go.

### 4. Invoices — 11 columns, 197px over. Cut two.

Today: ☐ · # · Invoice (136) · Tenant & unit (143) · Total / Bal (124) · Period (136) ·
Status (95) · Due (104) · Created (105) · Updated (106) · Actions (150).

Cut **Created** and **Updated** — 211px against 197 over, and it fits with 14px spare.

**One thing I found while measuring, which is not a column question:** the Actions cell on
this table contains a complete rendered invoice document — a 699px three-column table of
Description / Period / Amount, four of them on one page. It is presumably a print or
preview panel that is always built and visually hidden. It is the reason Actions is 150px
here and 44px on a report, and it is worth someone's half hour.

### 5. Expenses — 10 columns, 53px over. Cut one.

Today: ☐ · # · Description · Category · Amount · **Cash & Bank Account** · Building ·
Date · Actions.

Cut **Cash & Bank Account**. Which account an expense was paid from is a books fact; it
belongs on the expense itself and in the cash & bank statement, not in a list whose
question is "what did we spend, on what". It is the widest column after Description.

That one cut clears 53px with room to spare. **Nothing else on this table is spare** — six
facts and two pieces of chrome.

### Owner invoices — 8px over. No cut.

Eight pixels is the sticky Actions column's own shadow. It carries **Created** and would
fit comfortably the moment the pair above goes; until then, leave it alone. A column is
not worth 8px.

## What I would not cut, anywhere

**Tenant & unit** (190px on the report, 143px elsewhere) is the widest column on four of
the five tables and the first thing anyone looks for. It wraps to two lines by design —
name above, unit below. It is not a candidate.

**Status** looks cuttable because the money columns imply it (`Bal $0.00` means paid), but
it carries states the money cannot show — cancelled, draft, written off — and it is what
people filter on.
