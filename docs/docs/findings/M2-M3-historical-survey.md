> **Superseded 2026-11-07 (ADR-049):** "not possible yet" is now "not applicable yet": there is no production and no historical data to survey. The A3/A4 queries are **dormant** (ADR-049 D3) and run on the imported data the first time real data is imported.

# M2 and M3: survey of historical duplicates (item 7)

**Date:** 2026-11-06
**Status:** **not possible yet.** No production snapshot or production read access is available to this workspace.

## What was checked

- The new repos (`sukaan-api`, `sukaan-web`) contain no `.env` and no database credentials.
- The only connection string found on this machine is in the predecessor repo's `server-skyproperty/.env`, which is marked `NODE_ENV=development` and points to the `skyproperty` database on an Atlas cluster. One read-only survey ran against it. It used only `estimatedDocumentCount` and `aggregate` with `$group`, `$match` and `$sample`, with `readPreference=secondaryPreferred` and `retryWrites=false`. The script is kept at the session's scratch path and can be re-run.
- **Result: that database is a development database, not production.**

| Collection | Documents |
|---|---|
| Company | 1 ("Sultan Business Park") |
| Invoice | 2 (created 11–13 June 2026) |
| FinancialPayment | 1 |
| OwnerInvoice / OwnerInvoicePayment | 0 |
| User / Tenant | 3 / 1 |

  - It has no duplicate receipt numbers.
  - Its receipt numbers look like `RCP-2026-00001` and its invoice numbers like `INV-2026-00001`. **These are sequential, not random 4-digit numbers.** Either the predecessor code made them differently from the code M3 describes, or the formats changed later. Step 1a's pinning test confirms which format current code produces.
- A follow-up attempt to list the *other* databases on that cluster was blocked by this session's safety controls. No further attempt was made.

## What the schema already tells us (no data needed)

- `FinancialPayment.receiptNumber` has **no unique index**. Duplicates can exist as rows, so they can be counted from a snapshot.
- `Invoice` has `@@unique([companyId, invoiceNumber])`. Invoice-number collisions **cannot exist as rows**: they show up as failed inserts (500 errors). They can only be sized from **server logs** (unique-constraint errors on `Invoice`), or by comparing invoices per Company against the 9,000-number space.
- `OwnerInvoicePayment` has `@@unique([companyId, receiptNumber])`, so it can't hold duplicates.

## Ready-to-run read-only queries (for when access exists)

1. Duplicate receipts: group `FinancialPayment` by `{companyId, receiptNumber}` where the count is more than 1. Report the number of groups, the rows involved, the first and last `paidAt`, how many groups span several invoices (the deposit-settlement case), and how many fall within one day (the race case), per Company.
2. Invoice-number exposure: invoices per Company, and the share that use the random 4-digit format. Collision probability grows with the square of the count per Company.
3. Server logs: count Prisma `P2002` errors on `Invoice_companyId_invoiceNumber_key` per day.

## What this means for the M2 fix

Until the survey runs, assume production has duplicate receipt numbers that customers already hold. The fix stays as proposed: a counter for new numbers, a uniqueness rule that covers only new records, and the historical duplicates listed rather than renumbered.

**Round-2 question:** can the human provide either a read-only production user (ideally on a secondary), or the anonymised snapshot once the procedure is approved, and the production API logs?
