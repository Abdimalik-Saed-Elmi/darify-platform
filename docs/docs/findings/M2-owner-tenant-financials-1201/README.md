# M2 lane `m2-owner-tenant-financials` (ticket 48): 11 read routes, 1 December 2026

**Verdict: PASS, twice, stable. Every request agrees on status, and no request answers 5xx on either side. Ten routes are identical. One route carries one declared class: the ticket-57 enum order, 6 members.**
Both comparator reports say `"verdict": "PASS"` and both runs exited 0. `retake-verdict.log` records "report verdict PASS and exit code 0 - the two channels agree" for runs 1 and 2.

## The four numbers

| | count | artifact |
|---|---|---|
| routes compared | 11 of 11 | `route-summary.txt`; `comparator-report-run1.json` `coverage.unplanned = []`, `coverage.foreign = []`; 124 comparisons per run |
| identical, ON DATA | 8 | tenant/invoices, tenant/payments, owner-invoices, owner-invoices/:id, owner-invoice-payments, owner-invoice-payments/:id, property-owner/financials, manager/financials (row counts per principal: `premise.txt`) |
| identical, reached on an EMPTY PREMISE (differences predicted, not measured) | 2 | `waafi-status/:referenceId` (0 WaafiPayTransaction rows, so it compares 404/404 only); `pdf-context` (0 CompanyPdfSettings rows, so only the defaults and the Company row are compared, not the stored-settings arm) |
| declared to a reviewer | 1 | `tenant/invoices/:invoiceId`: 1 class, 6 members, 1 cause (`expected-differences-owner-tenant-financials.json`). It answers 200/200 or 404/404 everywhere, so it is in the COVERED union only if a reviewer accepts the class |
| unreached | 0 | no 5xx on either side, `coverage.unplanned = []` |

## Opening proof: the comparator bites (`plant/`)

One OwnerInvoicePayment (legacy `6afd596acb73743928a0276e`) had its `amount` raised by one cent on PostgreSQL, from 400 to 400.01.

- **The plant landed.** The UPDATE returned the row, the value read back as 400.01, and exactly one table checksum moved (`owner_invoice_payment`, see `plant/plant-landed.txt`).
- **The comparator caught it.** It answered **FAIL with exit 1**, and the report verdict agreed. It named the cent at three pointers, each tagged MONEY: `/data/amount` on `owner-invoice-payments/:paymentId`, `/data/1/amount` on the list, and `/data/payments/0/amount` on `owner-invoices/:ownerInvoiceId` (`plant/comparator-report-planted.json`, `plant/planted-retake.log`).
- **The plant was reverted.** The value was set back to the literal 400, not 400.01 minus 0.01. The full in-PostgreSQL measurement then matched `measure-run2.txt` byte for byte (`cmp` exit 0, `plant/plant-reverted.txt`).
- **PASS after the revert.** `comparator-report-run1.json` is the first run after the revert: **PASS, exit 0**.

## Data and money

- **The tables.** 32 models were loaded idempotently. Load 1 and load 2 agree on every row count and every in-PostgreSQL sha256 over `to_jsonb(row)` (`byte-identical-cmp.txt`). Every row carries `legacy_id`: the second column of `measure-run*.txt` equals the first on every table.
- **The money gate.** `assert-money-verdicts.mjs` was run on all 32 models: **exit 0**. It found 66 Float fields, each with a verdict and none transformed (`money-verdicts.json`).
- **Money in the bodies.** In the response bodies money was compared exactly, with no epsilon: `money.comparedExactly = true`, `money.epsilonUsed = false`, 0 money-tagged differences. The money LEAVES are tagged in `rules-m2-owner-tenant-financials.ts`, and the plant shows the tags fire.
- **Money the responses omit.** `compare-money-tables.mjs` was run over all 32 models, with its new `M2_MONEY_TABLE_MODELS` override. It answered **PASS, exit 0**: 5141 numeric values compared exactly, row by row by legacy_id, with 0 unpaired rows. One value differs, and it is the m2-associations declaration re-verified, not a new one: `Account.balance`, a one-ulp gap in the raw BSON (20757.399999999998 against 20757.4), where the application's own MongoDB client reads 20757.4. That account balance is not on any of this lane's bodies (`money-tables.json`).
- **Nothing was excused by a broad class.** The one declared class sits at `/data/utilityCharges/(order)`. Every utilityCharges member, `amount` included, is compared element by element after the sort, and all are equal.

## The one cause (declared, NEEDS A REVIEWER)

**The enum order is declaration order on PostgreSQL (ticket 57, lane 47's precedent).**

- `getTenantInvoice` orders `utilityCharges` by `{ type: "asc" }`, and `UtilityType` is an enum. MongoDB sorts the strings (ELECTRICITY, WASTE, WATER); PostgreSQL sorts by the enum's declaration (ELECTRICITY, WATER, WASTE). So WATER and WASTE come back swapped on the 6 invoice-detail requests whose invoice has both.
- The select carries no id, so lane 47's `sort-array by id` cannot key the members. **`byValue` was added to the rule** (`normalisation.ts`, `run.ts`). It keys on `type` literally on both sides, and it changes nothing when omitted. Members are compared after the sort; the order is reported once as `(order)`.
- The class is bounded (6 members) and pinned by `membersSha`. It must disappear when ticket 57 lands.

## Declared premises (measured, not manufactured)

- **0 WaafiPayTransaction rows** exist in the source. `waafi-status` is asked with a reference no transaction has, per tenant, and compares 404/404. The status read's write path (`finalizeWaafiPayTransaction` on a PENDING/PROCESSING row with a stored approval) was never exercised. **Reached on an empty premise: differences predicted, not measured.**
- **0 CompanyWaafiPaySettings rows.** `waafiPayAvailable` is `false` on both sides. The configured arm is not measured.
- **0 CompanyPdfSettings rows.** `pdf-context` compares the effective context built from defaults and the one Company row. The stored-settings arm (logo, colours, tax id as stored) is not measured. pdf-context is a verbatim-record read and no conversion touches it.
- **Property is outside the fixture**, as in the m2-leases and m2-utility-billing lanes. `Unit.propertyId` on 6 units, plus one Building's `propertyId` and `addressId`, are nulled on BOTH sides (`load1-report.json` `nulledForeignKeys`). Unit place names for those units are therefore compared without a Property name.
- **`OwnerLedgerTransaction.referenceId` is polymorphic.** 171 of 172 references are translated. 1 reference (`referenceType` SUPPLY_USAGE, whose target is not in the fixture) is carried unchanged. It is not on any of this lane's bodies.
- **The owner `abdimaliksaedelmi@gmail.com` has 0 OwnerInvoices and 0 payments.** His invoice and payment lists compare empty answers. His `financials` (8 Ownerships) is on data.
- **The fromHoldingDeposit filter was not touched.** Its NULL arm is safe by measurement (production count 0, darify-platform#22).

## Shim check (ADR-018)

The undeclared first run (989 differences, `comparator-report-undeclared.json`) held **no** `legacyId` and no translation-added column in any body. Every difference was an id's spelling, which became 47 derived `resolve-id` rules with none written by hand, or the order class. **No shim gap.** `derived-rules-not-ids.txt` lists the 5 groups that were not id spellings; all 5 are the order swap.

## Other evidence

- `harness-identities.txt`: each side stated its database from its live connection, with the clock frozen at 2026-12-01T12:00:00Z on both sides.
- `reads-wrote-nothing.txt`: the comparator's reads moved 0 of 32 MongoDB collections, and PostgreSQL `cmp` exited 0.
- `stability.txt`: both runs PASS, 124 comparisons each, and the 6 differences are identical by key and content sha.

## For a reviewer to attack

1. **The `byValue` extension of `sort-array`** (`scripts/ab-comparator/run.ts`, `normalisation.ts`). Could keying on a non-unique value hide a wrong member? With duplicate types, a stable sort keeps each side's own tie order, so a mismatch would surface as a member difference rather than be hidden. Confirm that reading.
2. **The two empty-premise routes.** Do not count waafi-status as identical on data.
3. **The money-tables override** (`compare-money-tables.mjs`, `M2_MONEY_TABLE_MODELS`). It is additive, and m2-associations is unmoved when the variable is unset.
4. **The opaque-id declarations** in `owner-tenant-financials-opaque-ids.json`, each measured on the lane copy before declaring. `Person` was added to the model set because `Ownership.personId` is set on 48 of 48 rows; it was not nulled.
