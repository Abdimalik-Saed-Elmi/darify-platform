# Backlog 12: what the manager's dashboard should drop and keep

**Design, not build**, as the owner asked. 15 November 2026. Nothing in this document was
implemented; the manager's dashboard is exactly as the consolidation left it.

## What a building manager actually is, in this system

Read from the navigation and the endpoints, not assumed:

- **Scope:** their assigned buildings. The page reads `/api/v1/manager/dashboard`,
  `/api/v1/manager/buildings` and the manager financials endpoint, and the API scopes each by the
  manager's assignments. **The figures are already theirs** — it is the composition that was
  never designed, not the data.
- **They can reach:** the register (buildings, units, unit types, owners, assignments), letting
  (tenants, leases, maintenance), rent and charges (invoices, payments, service bills), owner
  invoices and payments, cash and bank, expenses and expense categories, the property and money
  reports, the shop and stock, and SMS.
- **They cannot reach:** the books — no chart of accounts, no journals, no balance sheet, no
  profit and loss — and no association, no real estate, no staff or payroll.

That last line decides most of what follows.

## Drop

| What | Why |
|---|---|
| **Net Income, and the Profitable / Review needed badge** | It is income minus expenses — a verdict on profitability. A manager has **no books, no profit and loss, and no balance sheet**, so they cannot check it, cannot explain it, and will be asked about it anyway. A number nobody on that screen can audit is a number that will be argued with. It is also the one figure whose meaning changes with expenses they do not control |
| **Total Expenses** (already gone from both) | Correctly dropped by the consolidation; it should not come back for the manager. Their expense question is "what did this building cost", which the expenses report answers with a building filter |
| **Recent expenses** | The manager page passes an **empty list** to this card, so it can only ever show its empty state. Either it gets the manager's own building expenses or it goes. See the defect note below |
| **The company hero** | It greets with the company's name and logo. A manager works for one or two buildings, not the company; the hero should name what they manage |

## Keep

| What | Why |
|---|---|
| **The stat row** — units, occupied, vacant, tenants | This is the manager's job in four numbers, already scoped to their buildings |
| **Total Collected, Rent, Deposit** | They chase rent; this is the answer to "how are we doing this month" |
| **Outstanding** | The first thing a manager looks at in the morning. It should arguably be the **largest** figure on their screen, not a second-line one |
| **Service charges collected** | They raise service bills and record meter readings |
| **The building cards** | Their buildings, with the managed figures |
| **The twelve-month collected chart** | Their own collection trend, and it answers "is this month unusual" |
| **The occupancy donut** | Occupancy is half their work |
| **Pending maintenance** | The single most useful card on a manager's screen, and today it sits **below both charts** because that is where an owner wants it |

## Reorder — the part that matters more than the dropping

The admin's dashboard leads with money because an owner reads money first. A manager's day is
units, tenants, rent owed and repairs. The same cards in a different order would serve them better
than any amount of removal:

1. **Outstanding** and **Pending maintenance**, together, at the top — the two things that need
   doing today.
2. The stat row — units, occupied, vacant, tenants.
3. Collected: total, rent, deposit, service charges.
4. The building cards.
5. The charts.

## The quick actions are right as they are

Add Tenant, Record Payment, New Lease, Add Unit, Maintenance, Reports: a manager can complete
every one of those, so none should be hidden. An action a role cannot finish is worse than no
action at all — that is the bell principle applied to buttons.

## One defect found while designing, not fixed (his instruction was design, not build)

**The manager's "Recent expenses" card is fed an empty array by the page itself**
(`app/dashboard/building_manager/page.tsx`, `recentExpenses={[]}`). After the two dashboards
became one, that card renders on the manager's screen and can never fill. It is one line either
way — give it the manager's building expenses, or do not render the card when nothing can feed it
— and it is listed in `TO-OWNER.md` rather than changed here.

## What this would cost, if he says build it

The view is one shared component with props. Dropping is three props and two blocks behind a
single `variant` (or, better, an explicit `audience: "owner" | "manager"`), and the reorder is a
second arrangement of the same blocks in the same file. **Not measured in hours** — but it is one
file, no endpoint, no new figure, and nothing the API has to learn.
