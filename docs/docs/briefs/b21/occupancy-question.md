# "Does occupancy mean 4 of 16, or 4 of 4?" — what the code says today

Read on the landed line (API `5340557`, web `980bfa1`) on 14 November 2026, for the owner's
question in the interface mandate. Nothing was changed.

## The short answer: the system has already answered it once — your own ruling of 13 November

Occupancy and vacancy **follow the Property Management role**. The dashboard controller says
so in its own comment (`src/controller/admin/dashboard/DashboardController.ts:98-104`):

> Brief 17 (the owner's ruling of 13 November 2026): vacancy and occupancy are Property
> Management ... neither vacant nor part of the Building's occupancy (Dayax: four of four
> let, not four of ten). The total `counts.units` is the register and stays whole.

So the business reading — **4 of the 4 managed, 100%** — is the one already built, and the
register total stays 16 on purpose.

## The 25% on the screen today is neither reading. It is a mixture.

| Figure | Where it comes from | Scope |
|---|---|---|
| `counts.units` = 16 | `prisma.unit.count({ where: unitBaseWhere })`, `DashboardController.ts:153` | the **register**, every unit |
| `unitsByStatus.OCCUPIED` = 4 | `unitsByStatusFromCounts(countUnitsByOccupancy(occupancyUnitBaseWhere))`, `:244` and `:316` | **role-scoped**, the 4 managed |
| `unitsByOccupancy.vacant` = 0 | the same role-scoped counts, `:380` | **role-scoped** |
| The stat card's "25% occupancy rate" | `occupiedUnits / totalUnits`, `app/dashboard/admin/page.tsx:351`, shown at `AdminDashboardView.tsx:590` | **a role-scoped numerator over a register denominator** |
| A building row's `occupancyRate` = 100% | occupied and total **both** role-scoped, `DashboardController.ts:330-339` | **role-scoped**, consistent |

So **the two readings already disagree inside today's dashboard**: the stat card says 25%
and the buildings overview, from the same endpoint, says 100% for Dayax. The mockup's 25%
inherits the stat card's formula, so it inherits the mixture.

That mixture is also why the figures look broken: 16 units, 4 occupied, 0 vacant, and
16 − 4 ≠ 0. The 12 units are on the register and outside the role, so they are neither
occupied nor available — exactly what the spec's grey donut slice is for.

## What we recommend, for you to rule

**Occupancy means the business: 4 of 4, 100%.** It is what your ruling already built, it is
what the building rows already say, and it is the only reading where the numbers add up.
Then:

- the stat card reads **100%**, and its context line carries the register: "4 of 4 managed".
- the register total stays its own figure — "16 units, 4 in management" — so nothing is
  hidden.
- the donut's three slices are occupied (4), vacant and available (0), not in property
  management (12), and the footnote says the 12 are owned but not managed.
- the ring on the Occupied stat card shows the same 100%.

**If you rule the other way** — occupancy means the portfolio — then the numerator must
change too, not just the label: it would have to count every let unit on the register, not
only the managed ones, or the mixture stays. Say which and it is a small change either way;
the figures are in one controller and one page.

**Nothing has been changed on this.** The dashboard keeps today's formula until you rule.
