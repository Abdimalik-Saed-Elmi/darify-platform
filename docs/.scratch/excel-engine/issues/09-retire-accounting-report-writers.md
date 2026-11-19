# 09 — First migration batch: the accounting reports

**What to build:** The six accounting and stock reports that each call the hand-rolled browser CSV
writer export through the engine instead, so their columns, escaping and number formats come from
one place: account balances, balance sheet, profit and loss, expenses, stock valuation and utility
profit. The old writer still exists after this ticket, so the batch stays green on its own.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Each screen's export is compared against what it produced before, and any difference is
      explained in the ticket rather than accepted silently.
- [ ] Money figures are copied from what the screen was given, never recomputed on the way out.
- [ ] Formula-safe cells, which none of these have today.
- [ ] The writer map is in docs/questions/b23/EXCEL-INVENTORY.md section 2.
