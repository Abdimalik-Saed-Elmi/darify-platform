# ADR-056 — Money on PostgreSQL: ADR-010 stands; rates and percentages are scaled integers; the conversion is its own phase

**Date:** 2026-11-24
**Status:** accepted
**Amends:** ADR-010 (its reason, and its Phase 1 timing). **Builds on:** ADR-042 (basis points), ADR-051.

**Question.** ADR-010 says money is stored as integer minor units, and PM's 149 `Float` fields convert in Phase 1. The migration brief's §2.1 says every money field becomes `Decimal(18,2)` and every quantity `Decimal(18,3)`. §4 of that same brief says settled product decisions must not be re-derived. Which representation does PostgreSQL get, and when does the conversion happen?

**Answer.** **ADR-010 stands. Money is integer minor units.**

It is not a proposal; it is built. Integer minor units are live on the tip in `assoc`, `sales` and `books` — levies and budgets, holding and reservation deposits, a Building's purchase price and asking price — each carrying `(ADR-010)` in its own schema comment. The system already holds two representations, which is the temporary state ADR-010 described with Phase 1 named as the moment PM converts. `Decimal(18,2)` would make a third and would require re-converting the fields that already comply.

**ADR-010's stated reason has expired and its conclusion survives anyway.** The reason given was *"Prisma's MongoDB connector has no `Decimal`"*, and on PostgreSQL that is gone. What remains is the exactness argument — largest-remainder apportionment, instalment checksums, Funds that balance — which integer minor units satisfy in the database *and* in JavaScript, where a `Decimal` arrives as a `Decimal.js` object.

**The rest of the 169 `Float`s are integers too, in named scales.**

- **Percentages** are **integer basis points**, 10000 = 100%, extending the convention already in use for Owner's Share, Participation Quota and meeting quorum (ADR-042). `CompanyOverride.percent` joins them.
- **Rates** — money per unit of measure — are integers in a **named sub-minor scale**, the scale in the field name (`ratePerUnitMicros`, millionths of the currency unit). A bill is then units × rate in exact integers, rounded to minor units **once, at posting**, which is what ADR-010 already requires. `Decimal(18,2)` on a rate would round `0.0085` per kWh to `0.01` — an 18% error on every metered bill. The seven are `UtilityCompany.ratePerUnit`, `UtilityCompany.buyingRate`, `UtilityBill.ratePerUnit`, `UtilityCharge.ratePerUnit`, `BulkUtilityBill.buyingRate` and `OwnerInvoiceLine.rate`. The seventh, `UnitType.serviceChargeRate`, is **money** — its own comment says "Monthly Owner Service Charge for Units of this type" — which is why a name decides nothing and the per-field verdict is read, not inferred.
- **The three fields that are two things at once** are **split into two nullable columns**, `…BasisPoints` and `…AmountMinor`, with a CHECK that exactly one is set and that it agrees with the sibling type enum: `UnitFeeSettings.serviceFeeValue` (sibling `serviceFeeType FeeAmountType`), `PromoCode.discountValue` (sibling `discountType PromoDiscountType`) and `FinancialPayment.discountValue`. A per-field verdict cannot decide these, because the verdict depends on a sibling row value — and Postgres can refuse what Mongo could not.
- **Money inside Json goes.** `UnitFeeSettings.additionalFees` is documented `[{ name, type: PERCENTAGE|FIXED, value }]`; it is lifted into a real table with the same split. The fee-terms snapshot kept on a closed Mandate — `{ serviceFeeType, serviceFeeValue, additionalFees }` — is rewritten in the new shape in the same change, or a reader has to handle both.

**The conversion is its own phase, after P4, one area at a time.** Measured on the tip, 69 distinct money and rate field names appear 8,544 times across **420 of the 1,015 TS files**, with about **344 references beside an arithmetic operator** (a name match, so it over-counts same-named locals and under-counts arithmetic split across lines — indicative, not a verdict). §5 is explicit that *"the schema, the DTOs and the route table are mechanical. The money rules are not"*, and 344 arithmetic sites are money rules. So:

- **P3** translates the schema with money still floating, as Postgres `double precision`, so the Mongo-against-Postgres comparison proves the database swap with behaviour literally unchanged.
- **P4** ports to NestJS against a recording taken on that same stable shape.
- **Then money moves, alone.** `books`, `assoc` and `sales` already comply, so `pm`, `utility` and `payroll` convert one area at a time, each reviewed by somebody who did not write it, each landing with its own reviewed delta against the golden master.

Every phase moves one variable, and the one phase whose answers legitimately change is the one reviewed field by field.

**Considered options.**
- `Decimal(18,2)` with ADR-010 superseded. Legitimate, because the ADR's premise genuinely expired, and the database would enforce the scale. Rejected: a third representation during the change, the already-compliant fields converted twice, and all 8,544 reference sites handling a `Decimal.js` object.
- `Decimal` in the column with integer minor units on the wire — what `STACK-MIGRATION.md` §4.6 actually recommends and what the archive does. Rejected: two representations by design, defensible only behind a gate proving nothing crosses the boundary unconverted, and no such gate exists.
- Converting all 169 inside P3. Rejected: P3's comparison harness is the proof and most of the work, and it cannot prove "the same answer" while every money field legitimately changes shape.

**What changed because of it.** `MONEY_EPSILON` stops being a design, but not for the reason §2.1 gives. The `0.01` evasion was already settled by ADR-012's amendment of 23 November — the threshold *"only looked load-bearing because the disclosure was silent"*, the blocker stays for a deliberate zero and no floor is named. Integer minor units remove the float comparison; they do not reopen that ruling. Also: the archive uses **six** Decimal precisions, not the two §2.1 attributes to it — `(18,2)`×90, `(18,4)`×25, `(5,4)`×9, `(6,3)`×8, `(18,3)`×8, `(6,2)`×2 — so the two-bucket rule was derived from a misreading of the one archive it cites.

---

**Amendment (2026-11-24, after ticket 07 built the list and a review attacked it). Four corrections
to this ADR, each found by doing the work it ordered.** The list, the gate that keeps it true and
the review are `docs/plans/MONEY-VERDICTS.md`, `scripts/money-verdicts/` and
`docs/findings/TICKET-07-review.md`.

**1. `OwnerInvoiceLine.rate` is money, not a rate.** The sentence above names it among "the seven"
rate fields. It is not one: `src/services/owner-invoice/owner-invoice.service.ts` computes
`const rate = roundMoney(...)` and then writes `amount: rate` — the line's amount *is* the rate,
for one period, with no multiplication and no pro-rating. So that sentence names seven fields of
which six are rates. The rate list is `UtilityCompany.ratePerUnit`, `UtilityCompany.buyingRate`,
`UtilityBill.ratePerUnit`, `UtilityCharge.ratePerUnit`, `BulkUtilityBill.buyingRate` — and, which
this ADR did not name at all, the nine stock and till rates: `InventoryUsage.unitCost`,
`StockBatch.costPerUnit`, `StockBatch.enteredCostPerUnit`, `StockBatchDraw.costPerUnit`,
`StockAdjustment.costPerUnit`, `StockAdjustment.newCostPerUnit`, `SaleProduct.sellingPrice`,
`SaleProduct.unitCost`, `PosSaleLineItem.unitPrice`. **Fourteen rates, not seven.**

**2. This ADR defines no scale for a quantity and no category at all for a map pin**, and 34 of the
169 fields need one. They are added by the list, and their scales are taken from the code that
rounds those values rather than chosen:
- **QUANTITY is integer millionths**, because `roundQuantity` (`src/services/stock/stock-rules.ts:28`)
  rounds to `1e-6` and `QUANTITY_EPSILON` is `1e-6`. The brief's `Decimal(18,3)` and the list's
  first draft both said thousandths, which would store a legal FIFO remainder of `0.00025` as zero
  while the emptiness test still read it as stock — a batch that both does and does not hold stock,
  with money posted against it.
- **GEO is integer hundred-millionths of a degree**, because pins are validated to 8 decimal places
  (`MAX_COORDINATE_DECIMALS`, `src/areas/core/address/coordinates.ts:26`) and `coordinateDecimals`
  exists to record the precision a pin was typed to. Microdegrees would make a row contradict its
  own recorded precision, and `latitude`/`longitude` are identifier keys in the double-sale
  detector.

**3. Seven `Json` fields hold money, not two.** This ADR names `UnitFeeSettings.additionalFees` and
the closed-Mandate snapshot. Also: `Invoice.rentPeriods`, whose `amount` is rounded by hand through
`round2()`, and the four payroll breakdowns on `PayrollLine` and `Payslip`. A fifth verdict was
needed and did not exist — **money that must stay unconverted**: `AuditLog.oldData`/`newData` are
verbatim before-and-after images of rows, money columns included, and the two gateway `rawResponse`
fields are a third party's own words. Converting any of those four would falsify a record rather
than correct it.

**4. The polymorphic field whose discriminator is not an enum.** Named above as the fourth; worth
adding that **`CompanyOverride.kind` is an unconstrained `String` too**, so the model held up as the
two-column pattern to copy carries the same flaw. Take its shape and give both discriminators a
real enum.

**What changed because of it.** The verdict list is the authority on which field is which, and it
is gated: `scripts/money-verdicts/check.py` refuses a schema with a field the list has never seen,
and its prover plants a model on the schema side to prove that. Where this ADR and the list
disagree, the list is right and this amendment says why.
