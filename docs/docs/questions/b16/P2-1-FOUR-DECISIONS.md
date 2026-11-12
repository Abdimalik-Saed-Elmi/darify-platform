# P2-1 slice 7: the four decisions (R9-24 to R9-27)

**For the owner. Source: `docs/questions/PHASE-0-questions-round-9.md` lines 91-133, checked against the code at `b15-int` (commit 85d2d52).**

**Where things stand.** P2-1 is the "books inversion": the books area must stop reaching into the property-management (pm) records. It is gate item 13: it must close before any client data is imported. Slices 1-6 and 7a are done and landed; the list of tolerated exceptions (the allowlist) went from 107 to 12 (the "65" in older notes dates from after slice 4). Slice 7 is the last slice and needs these four rulings. The owner has not answered them: "R9-24 to R9-27 (P2-1 slice 7's last four decisions): relayed to the owner. Not yet answered." (`PHASE-0-answers-round-9.md:13`; relayed again in `PHASE-0-questions-round-10.md:7`). All of P2-1 was estimated at 12-21 engineer-days (`docs/plans/PHASE-2-prerequisites.md`); that plan prices three of the four rulings, quoted below. No option changes a money figure by design; the risk lines say where a mistake could.

## R9-24. Where does an expense category live, and who keeps its link to the Ledger Account?
**Why it blocks slice 7:** the books still create, link and rename expense categories (a pm record), and the link decides which account an Expense posts to. Writes today: `accounting.service.ts:312-365` (create, rename, rename-all) and `books.service.ts:306, 337`; reads in the chart, the sync and the posting step (`category:<id>`). Lines have moved slightly since the question was written; the P&L read is now `accounting-reports.service.ts:148` (was 147). The 2 allowlist entries are still there (`known-code-violations.ts:77-78`).
- **(a) Category stays pm's; pm keeps the link.** Build: the books tell pm "account created" or "account renamed" through two small notifications; pm makes its own category write; the expense posting carries the account directly instead of a category id. Cost: not estimated (the plan excludes it: "waiting on R3-1"); measured: 5 write sites in 2 files, 2 allowlist entries, 3 new tests (created, linked, renamed), plus the P&L read. Money risk: this is the path that picks the account an expense posts to, so the ledger reviewer must see it; it is reversible (two functions, one field). Leaves for later: the Expense home (ADR-019) stays undecided.
- **(b) Category moves to the books** (amends ADR-019). Smaller to code, no notifications. Risk: moves a pm record into the books on convenience. Leaves: the Expense home becomes half-decided by accident.
- **(c) Leave the 2 entries and 5 writes** on the list; P2-1 closes with 2 exceptions, noted for Phase 1. Cost now: nothing; the gate criterion stays unmet.
- **Recorded default: (a):** every other module already works this way and it decides nothing ADR-019 has not.
- **Owner so far:** R3-1 (books writing module records) was settled as "Yes, tolerated and tagged; P2-1 inverts them first" (`docs/decisions/ALL-QUESTIONS-CLOSED.md:56`, a default). Nothing on this choice.

## R9-25. How does a WaafiPay approval reach pm to become a recorded Payment?
**Why it blocks slice 7:** the webhook controller (`controller/public/WaafiPayWebhookController.ts:123, 201`) imports pm's `finalizeWaafiApprovalOrAlarm` and `handleWaafiPayHppWebhook` directly; that import is the last books-to-pm code entry on the rail (`known-code-violations.ts:65`). Confirmed unchanged. Only rent invoices use it today.
- **(a) A registry keyed by transaction kind** (new file `services/books/ports/payment-rail-port.ts`; pm registers the one kind). Cost: 0.5-0.75 engineer-day (plan); one file plus one registration. Money risk: low; the safety refusals (amount mismatch, finished states) stay in the controller. Leaves: a second rail client (levies, sales deposits) registers later.
- **(b) Move the webhook controller into pm.** Contradicts ADR-009 (rails belong to the books) and leaves other modules no way in. Not estimated.
- **(c) Keep the one import**, tolerated, for Phase 1. Cost now: nothing; criterion 1 unmet by 1 entry.
- **Recorded default: (a):** it is ADR-009's intent and the smallest change.
- **Owner so far:** nothing found.

## R9-26. Cut the three stored links from the WaafiPay record to Invoice, Tenant and Payment?
**Why it blocks slice 7:** the three schema links (`prisma/schema.prisma`, model `WaafiPayTransaction`, around lines 2980-2985; `known-violations.ts:39-41`) are the last schema entries of the gate. It would be the first schema change in P2-1.
- **(a) Drop the two formal links and their back-links on Invoice and Tenant; keep the three id fields.** The database stores only ids, so no data changes and no migration. Cost: 0.5-1 engineer-day (plan). Measured: 4 pm reads rewritten (`waafi-invoice-payment.service.ts:816, 834, 959, 1584`, matching the question), and the ledger snapshot file updated in the same commit. Money risk: those 4 reads sit on the path that records a gateway payment, so the ledger reviewer must see them; undone by one schema edit.
- **(b) Move the record to pm.** Contradicts ADR-009; the rail port (R9-25) would become pm calling pm. Not estimated.
- **(c) Leave the three links;** close with "code 0, schema 3" for Phase 1. Cost now: nothing.
- **Recorded default: (a):** the treatment every other books-held module reference already gets (ADR-041(g)).
- **Owner so far:** nothing found.

## R9-27. Put two report files on the map so "every books file is mapped" can be true?
**Why it blocks slice 7:** `services/report/` is unmapped in `area-register.ts` (still true), yet two files in it are books or stock code in substance: `accounting-reports.service.ts` (health check, trial balance, P&L) and `stock-valuation.service.ts`. The second also creates opening stock batches from three GET calls in `AccountingController.ts:212, 220, 322` (confirmed).
- **(a) Map both by name now** (books and stock) and make "open legacy stock" a stock-owned method the books call. Cost: 0.25-0.5 engineer-day (plan); 2 map lines, no file moves. Risk: the GET-triggered write stays as it is (a named Phase 1 item), so viewing a page can still create opening batches; any new crossing found is recorded, not hidden.
- **(b) Wait for Phase 1 task P1-T1** to map reports whole; close P2-1 with the two files unmapped. Cost now: nothing; the books' own health check stays formally outside the gate.
- **(c) Move the two files** into the books and stock folders. Same effect as (a); the source says "30 import changes", but I measured 5 source files that reference the two services, so treat 30 as unverified.
- **Recorded default: (a).**
- **Owner so far:** nothing found.

## Not covered by these four
Of the 12 remaining entries, 2 are R9-24, 1 is R9-25, 8 are other `accounting.service.ts` reads of module records (Invoice, Payment, Expense, utility bill, supplier bill, sale, stock batch, owner ledger), and 1 is an AccountingController import of the payment-split service. The source does not say these need a ruling. Slice 7 also still owes two small items from the ledger review (add a company id to three port calls; the S6-F2 double writer, `run2-p21-7a-ledger-review.md`).

| id | default | cost of default | cost of the alternative |
|---|---|---|---|
| R9-24 | (a) pm keeps category and link | not estimated; 5 write sites, 2 files, 3 tests | (b) not estimated, amends ADR-019; (c) 0 now, gate unmet by 2 entries |
| R9-25 | (a) registry port | 0.5-0.75 day | (b) not estimated, against ADR-009; (c) 0 now, gate unmet by 1 entry |
| R9-26 | (a) make links opaque | 0.5-1 day, 4 reads rewritten | (b) not estimated, against ADR-009; (c) 0 now, gate unmet by 3 schema entries |
| R9-27 | (a) map two files | 0.25-0.5 day, 2 map lines | (b) 0 now, 2 files unmapped; (c) as (a), "30 import changes" (unverified; 5 files measured) |
