# Brief 15 G: defect M14 (a bulk rent run can bill a utility twice)

**Branch:** sukaan-api `spike/b15-m14`, from `phase-0/boundaries` @ ee28fae. Tip **b36cd8e**.
**Status:** the code, the tests and the ledger review findings F1 and F2 are done and pushed. **The gates are not run yet:** they wait for the slot. This report is a draft until the slot section below is filled in.
**Money code:** ledger review 1 (`m14-ledger-review.md`) is ACCEPTED WITH FINDINGS. F1 and F2 are closed in 7d69a0f and b36cd8e. **A re-review of those two commits is needed before landing.**

## Commits
| Commit | What |
|---|---|
| 438e749 | Tests only, for the bulk run (fail on ee28fae code) |
| 66446c7 | Fix: one transaction in the bulk run, the M14 partial unique index, P2002 answered as the 409 overlap refusal |
| 7d69a0f | Tests only, for review F1 and F2 (fail on 66446c7 code) |
| b36cd8e | Fix: the single invoice create and the invoice period change, one transaction each |

## What changed
- **The module copied:** `invoicePendingUtilityCharges` (`utility-charge.service.ts`). Its shape is `withCashAndBankTransaction`, with the number taken through `tx` (M3) and a re-run of the whole invoice on a write conflict. The index follows `PARTIAL_UNIQUE_INDEXES` and its mongo test.
- **The bulk run** (`bulk-invoice-generate.service.ts`, `createLeaseInvoice`):
  - The invoice number, the Invoice and its Utility Charges are one transaction.
  - Attaching waiting charges and posting the books (`syncInvoiceBooksNow`) stay after the commit, as before (see F5).
- **The index** (`src/lib/partial-unique-indexes.ts`): `UtilityCharge_companyId_unitId_type_periodStart_key`.
  - Its key is `{companyId, unitId, type, periodStart}`, with partial filter `isDeleted: false` plus `createdAt >= T`.
  - "Non-cancelled": a Utility Charge has no status field. Its soft delete is its cancellation, so the filter is the same as the overlap check's (`isDeleted: false`).
- **The refusal:**
  - `isUtilityChargePeriodTaken(err)` matches a P2002 that names the M14 index.
  - `periodTakenRefusal(...)` builds the existing 409 refusal, "This unit already has a <type> charge for that period".
  - It is used in four places: the bulk run, `recordUtilityCharge`, `createInvoice` (F1) and `updateInvoice` (F2).
- **F1 (`InvoiceController.createInvoice`):** the number, the Invoice and its charges are one transaction. A duplicate now answers the 409 and writes nothing. Before this, it answered 500 and left an Invoice with no charge and no posting.
- **F2 (`InvoiceController.updateInvoice`):** the Invoice update and its charges' period updates are one transaction. A duplicate now answers the 409, and the Invoice is left as it was.
- The generic test in `partial-unique-indexes.mongo.test.ts` now fills in an index's equality filter, so its documents are covered by the new index.

## Tests (fail, then pass)
- `src/services/financial/bulk-invoice-m14.test.ts` (FakePrisma, runs in the full vitest):
  - a throw between the Invoice and its charges writes nothing (no Invoice, no charge, no number), and the re-run bills once;
  - a re-run of the same period is the overlap refusal;
  - a P2002 inside the transaction is the 409 and rolls back the Invoice;
  - F1: a single create that meets the index gets a 409, with no Invoice and no number;
  - F2: a period change that meets the index gets a 409, and the Invoice and its charge are unchanged.
- `src/services/financial/bulk-invoice-m14.mongo.test.ts` (real mongod, `TIER2_INDEX_TEST_URL`, `prisma db push` plus `applyPartialUniqueIndexes`):
  - the M14 index is in the release list and is built;
  - **two concurrent bulk generates**, both held after their overlap check: exactly one charge and one Invoice, and the other run gets the overlap refusal;
  - an injected throw between the Invoice and its charges writes nothing;
  - the index refuses an identical charge, while a different type, a different period, or a slot freed by a soft delete is allowed;
  - **F1:** two concurrent single creates (utility-only) give one Invoice and one charge, and the loser gets the 409;
  - **F2:** a competitor charge is committed after the period change's overlap check; the change gets the 409 and leaves the Invoice and its charge unchanged.
- **Expected fail-first:** on 438e749, the bulk cases fail. On 7d69a0f, the F1 and F2 cases fail and the bulk cases pass. On b36cd8e, everything passes. *Results: pending the slot.*

## Gates (pending the slot)
One hold, `C:\dev\sukaan-wt\.b15-m14-scripts\stage-all.sh`, on ports 27254 and 4254 (4254 is not opened). Logs go to `.b15-m14-scripts\gates\`.
- fail-first fake and mongo: _pending_
- tsc: _pending_
- architecture: _pending_
- full vitest: _pending_
- live mongo suites: _pending_
- golden master (hook `scripts/phase0-through-step9-with-8.ts`, against `three-base/golden-master-out/base-steps`): _pending_. Expected 31/31 identical. The hook applies no partial index, and the numbers and writes are unchanged.

## Findings recorded, not fixed (ledger review 1)
- **F3 (LOW to MEDIUM): the index is narrower than the overlap rule.** It keys the exact `periodStart` instant, so two cases can still race through it:
  - (a) overlapping periods with different starts;
  - (b) the same month stored at different instants. Bulk stores local `startOfDay`; other entries can be stored at UTC midnight; and Section A changes how the business day is computed.

  In sequence, the overlap check still catches both. The index never refuses something the overlap check allows. **Later fix:** normalise `periodStart` to the business-timezone month start before every write, or claim a document per Unit, type and month inside the transaction.
- **F4 (MEDIUM, the release step): one shared cutoff T.** M14 uses the single `UNIQUENESS_CUTOFF` of M1 and M2. On a database where M1 and M2 already exist with an earlier T, the M14 index covers every charge since that T. One duplicate since then (which is exactly what this defect produces) makes `indexes-up` refuse with `DUPLICATES`. Moving T then makes M1 and M2 report `CONFLICT`, so that database has no supported way to take the index.
  - **For the cutover run-book:** before the step, run `indexes-up --dry-run` and a duplicate check on UtilityCharge (same companyId, unitId, type and periodStart, not deleted, created since T). Resolve any duplicate by the reversal rules, never by removing it.
  - **The structural fix (later):** a cutoff per index (`introducedAt`).
  - The demo seed path applies no partial index, so the demo has this protection only if `indexes-up` is run against it.
- **F5 (LOW, unchanged): the books posting stays outside the transaction.** A posting failure raises the M4 alarm, as before. A process stop between the commit and `syncInvoiceBooksNow` leaves a committed, unposted Invoice with no alarm row, picked up only on its next change. `invoicePendingUtilityCharges` posts inside its transaction; doing the same here would close this. It was kept outside so that a posting failure does not start refusing invoices (no other behaviour changes).
- **F6 (INFO): the counter.** A rollback now takes no number (an improvement). Every invoice transaction writes the one counter document, though, so concurrent runs write-conflict and retry five times. An exhausted P2034 escapes `bulkGenerateInvoices`: the remaining leases are not processed while the earlier ones have committed. Each Invoice is whole, and a re-run is safe.
- **F8 (LOW, existing behaviour, now also enforced by the index): a cancelled Invoice's utility cannot be re-billed for that period.** Cancelling leaves the charges live, and `deletePendingUtilityCharge` refuses an invoiced charge. The coming reversal path must release the charge by soft-deleting it, which frees the index slot (tested). Relaxing the overlap query alone will not be enough.
- The seed (`src/prisma/demo-company.ts:648-675`) has the same non-transactional shape. It is seed-only (INFO) and unchanged.

## What the brief got wrong
- "Non-cancelled": UtilityCharge has no cancelled state, so the filter is non-deleted only.
- The single-invoice path (F1 and F2) was outside the brief, yet the index made it a new failure mode. It is now closed.
