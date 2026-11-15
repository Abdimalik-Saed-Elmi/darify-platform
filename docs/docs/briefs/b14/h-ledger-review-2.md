# Brief 14 H, ledger review 2: a Plot's utility rates (R10-R15) and the building-assertion guard (R10-R13)

**Reviewer:** independent ledger reviewer. I only read code. Nothing was checked out, run, edited or committed.
**Range:** sukaan-api `spike/b14-h`, `b25bda5..0146c60` (cdb7e38 and 0146c60), read with `git -C C:\dev\sukaan-wt\b14-h diff` and `git show 0146c60:<path>`.
**Against:** `h-ledger-review.md` F4, `PHASE-0-answers-round-10.md` (billing is right, and the screen shows the company-wide rates), `r10/RULINGS-GRILL.md` R10-R13 and R10-R15 (a), `h-report.md` §5c, CONTEXT.md, ADR-009, ADR-010, ADR-028 and ADR-041.

## Verdict: APPROVED, with findings

F4 is closed as the owner ruled. The preview, the unit list and billing now resolve a Unit's rates through the same function, `inHouseRatesForBuilding`, so the screens show what billing charges. No figure changes for any Unit that has a Building. The bulk generate cannot bill a Plot's utilities twice through the preview, a re-run or an existing charge, apart from the pre-existing crash and race gap in G4, which this change did not create. No finding blocks the merge.

## What I checked

**Units with a Building: rates, amounts and read counts are unchanged.**
- Before the change, both screens called `inHouseRatesForBuilding(companyId, buildingId)` and cached the result per Building. An empty `{}` is truthy, so it was cached too. `inHouseRateReader` (`utility-charge.service.ts:85-95`) makes the same call with the same key and keeps the same per-request cache. The provider read count per Building is the same: one.
- Billing (`prepareUtilityCharge`, `utility-charge.service.ts:321`) is untouched. The selection rule (`:66-75`: first provider by `createdAt` that is company-wide or assigned to the Building) is unchanged.
- Every amount is still priced only by `priceUtilityCharge` inside `prepareUtilityCharge`. The screens show rates and never price anything.
- The golden master compared identical on 31 of 31 (builder's §5c). That is consistent with the code: the seed has no Plot.
- The only new reads are one provider read per request for the `null` key, plus `previousMeterReading` for each Plot that now has a rate. Both happen only when a Plot is in scope.

**A Plot gets exactly the rates billing uses.**
- The screens pass `unitBuildingId(unit)`, which is null for a Plot (`unit-place.ts`). Billing passes `lease.unit.buildingId`, also null. Both reach the same `serves` test (`:68`): `assignedBuildingIds.length === 0 || (buildingId != null && includes)`.
- A provider assigned to a Building can therefore never serve a Plot. This is tested for the preview, the unit list and billing (`leased-plot.test.ts:144,155,177`).
- The amount is correct: 10 m³ × 1.5 = 15, from previous reading 0 (`:144-153`, `:165-175`). PM money stays Float under ADR-010 Phase 0, and books rounds it once at posting. No new money field is added.

**The bulk generate bills a Plot's utilities once.**
- The generate never reads `row.utilities`. It always goes through `prepareUtilityCharge` (`bulk-invoice-generate.service.ts:589-608`), and that function refuses with a 409 if any charge of that type overlaps the period (`utility-charge.service.ts:329-341`, any amount, invoiced or not).
- The charge created on the invoice already carries its `invoiceId` (`bulk-invoice-generate.service.ts:678`). So `attachPendingUtilityCharges` (`:682`) cannot attach it a second time, because it selects only rows with no invoice.
- **A re-run:** the rent is skipped because the period is already invoiced, and the utility line is refused by the overlap check. No second charge is created.
- **An existing waiting charge:** it is attached once by `:682`. If it is also entered again in the run, it is refused by the overlap check.
- Before the change, this API path could already bill a Plot. The change only lets the screen offer the line.

**Company scoping.**
- The providers are filtered by `parentCompanyId: companyId`, `isOwnCompanyUtility`, `isActive` and `!isDeleted` (`utility-charge.service.ts:49-56`).
- The reader's cache is created per call and closed over one `companyId`, so nothing is cached across requests or across Companies.
- `previousMeterReading` is company-scoped. Its utility-bill fallback is keyed by a provider id that is already company-scoped.
- In the unit list, `companyId` comes from `getCompanyIdOrRespond`. A manager's list is still filtered by `buildingId` (`UtilityChargeController.ts:88-101`), so it shows no Plot, which is the same as before.
- No route, permission or Entitlement changed.

**Ledger non-negotiables.** None is affected. No Fund, Book, deposit, transfer, apportionment or instalment logic changed. No delete or edit path was added.

## Findings

**G1 (LOW): the architecture guard is a narrow text lint, and it can be evaded.** `src/architecture/unit-building-assertion.test.ts:18-23`.
- It catches the three forms R10-R13 (a) names, F1's exact cast and F2's `buildingId!`. It does not catch these equivalent ways of asserting a Building present:
  - `as` casts: `unit.buildingId as string`, `(unit.building as Building).name`, `(unit as any).building.name`;
  - a `!` after an optional chain: `unit.building?.name!`;
  - a `!` on the helper's own result: `unitBuildingId(u)!`;
  - a `!` on an alias: `const { building: b } = unit; b!.name`, or `(unit.building)!`;
  - a `NonNullable` whose argument nests a generic before the word "building", such as `NonNullable<Awaited<ReturnType<typeof f>>["building"]>`, because `[^>;]*` stops at the first `>`;
  - a `NonNullable` or `!` split across lines (the match is per line);
  - any `.tsx` or `.js` file, or anything outside `src`. The two live `scripts/golden-master/scenario.ts:136,916` sites remain, and the builder recorded them.
- I grepped `0146c60` for each of these shapes in `src`. **None is present today**, so the guard passes honestly.
- **Fix (optional):** add `as string`/`as Building` casts on `building`/`buildingId`, `building?.…!` and `unitBuildingId(...)!` to `FORMS`, with a forbidden-form case for each. Or record that the guard is a lint backstop and that tsc strict null checks remain the real control.

**G2 (INFO): the comment scanner does not recognise regex literals.** `unit-building-assertion.test.ts:27-46`.
- A regex literal containing `/*` (for example `/[/*]/`) would start "block comment" mode and blank code up to the next `*/`, which could hide a real site. That is contrived.
- The reverse case fails closed: a string such as `"Welcome to the building!"` fails the build, because strings are kept.

**G3 (LOW, existing behaviour now reachable for Plots): the preview and the generate disagree on a zero-amount charge.**
- The preview's `alreadyCharged` counts only `amount > 0` (`bulk-invoice-generate.service.ts:453-465`). The overlap check counts any charge (`utility-charge.service.ts:329-341`).
- So after a zero reading, the preview offers a line that the generate refuses with a 409. `createLeaseInvoice` then returns that error for the whole lease (`bulk-invoice-generate.service.ts:607`), so the lease's rent is not invoiced in that run either.
- Nothing is billed twice. The run is refused and the user sees the error.

**G4 (MEDIUM, existing behaviour, not introduced here; cdb7e38 extends it to Plots): the bulk invoice and its utility charges are written outside one transaction, and nothing enforces uniqueness.** `bulk-invoice-generate.service.ts:645-683`.
- The steps run in this order: the number is taken (`:645`), the invoice is created with `waterAmount`/`electricityAmount` (`:648`), the charges are created (`:678`), the waiting charges are attached (`:682`), and the invoice is posted (`:683`). They are separate writes.
- `UtilityCharge` has no unique index on Unit + type + period (`prisma/schema.prisma`, only `@@index([companyId, unitId, type])`, `[leaseId, invoiceId]` and `[invoiceId]`).
- **If the process stops between `:648` and `:678`:** an invoice carries a utility amount with no UtilityCharge behind it. A re-run then passes the overlap check and bills the same utility again on a utility-only invoice.
- **If two runs go concurrently:** both can pass the `findFirst` overlap check.
- This applies equally to Units with a Building, and it is a Phase 1 money-rework item (ADR-045/ADR-010 Phase 1, period lock and reversals), not a defect of this diff.
- **Fix:** route the bulk invoice through `withCashAndBankTransaction`, as `invoicePendingUtilityCharges` already does (`utility-charge.service.ts:~197`), and add a native partial unique index on `(unitId, type, periodStart)` for charges that are not deleted. The owner's R10-D rationale applies here: "a rule enforced only in code loses to a race".

**T1 (LOW): the tests catch the main regressions but leave gaps.** `leased-plot.test.ts:143-190`.
- **They would catch:**
  - the screens going back to `{}` for a Plot (`:155`, `:177`);
  - a Building-only provider serving a Plot, in billing, the preview and the list (`:144`, `:155`, `:177`);
  - the screen and billing disagreeing on the provider id (`:177`);
  - the generate not creating exactly one invoiced charge (`:165`).
- **They would not catch:**
  - the Plot invoice's `waterAmount`/`totalAmount` being wrong (the test asserts the charge, not the invoice's 215);
  - a second charge after a re-run, or after an earlier waiting charge (no idempotence case);
  - a provider from another Company leaking in (the world has only one Company);
  - a regression in the generated amounts of a Unit with a Building (only the preview's keys are checked for the flat).
- **Fix:** assert the invoice's totals in `:165`, add a re-run case that expects one charge and an error-free skip or 409, and seed a second Company's company-wide provider that must never appear.

**I1 (INFO): the screens and billing read the Building from different fields.**
- The screens read the relation (`unit.building?.id`; the preview's select has no `buildingId`, at `bulk-invoice-generate.service.ts:258-266`). Billing reads the raw `lease.unit.buildingId`.
- They can differ only for a dangling `buildingId` whose Building no longer exists. Nothing is hard-deleted, so no such row should exist. The answer would still differ only if a provider remained assigned to that id.

## Summary for the orchestrator
- R10-R15 (a) is built as ruled. The three places agree, Units with a Building are unchanged, a Building-only provider never serves a Plot, and a Plot cannot be billed twice through the preview, a re-run or an existing charge.
- R10-R13 (a) is built to the letter, and it is evadable (G1). Treat it as a backstop, not a proof.
- G4 is the one money-integrity gap, and it existed before this change. Schedule it with the Phase 1 rework, or with the R10-D unique-index work.
