# W2 report: Businesses section on the building page

Branch spike/b16-w2 (worktree /c/dev/sukaan-wt/b16-w2), based on 27f8984. Not type-checked or run (no node_modules, by instruction).

Modified: app/dashboard/admin/buildings/_components/BuildingDetailView.tsx (guard reason: Businesses section, optional dataModule prop on the local Section, hook call, imports; +30/-1; no existing element changed).
Created (all in buildings/_components/): building-businesses-types.ts, building-businesses-api.ts, BuildingBusinessesTable.tsx.

Analogues: hook = unit-history-api.ts / association-api.ts; table = StockHistorySection.tsx (hand-written table, Badge outline + tone map); dataModule = UnitDetailView Section; dates = formatOwnerInvoiceDate (UTC); money = formatMoney(minorToMajor()) as levy-types.ts.
Components: created 1 (BuildingBusinessesTable) plus 1 pure row builder; reused Section, Badge, Link, Lock, formatters.

Behaviour: nothing while loading, on error, or with no rows (retry off). One list sorted by start date; locked businesses are one row each, last, with "This needs the {name} module." Sales shows cost -> sold total only (dash when null / no closed deal). Association name links to the association page.

Not returned by the contract but wanted: none blocking. Assumed fields: sales period `currency` (contract has it), `unitCount` on all three, `name` per business entry.
Contract notes: the contract says ACTIVE/ENDED/LOCKED in capitals; existing Badge labels are sentence case, so pills read Active/Ended/Locked. STATUS map has {label, tone} only (no `chip`; no summary strip here). The 3.4 sentence "Order is fixed ... is NOT imposed" is garbled; the web sorts by effectiveFrom. A future-dated effectiveTo is shown as ENDED (any non-null effectiveTo).
Left out: nothing (no owner or trading P&L fields).
