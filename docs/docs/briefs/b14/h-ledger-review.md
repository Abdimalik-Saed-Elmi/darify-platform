# Brief 14 H: independent ledger review

**Reviewed:** sukaan-api `spike/b14-h` @ de5ef38 against eab3ecb (3 commits, 64 files). I only read the code: nothing was run, edited or committed.
**Read:** CONTEXT.md, ADR-009, 010, 018, 028, 045, 046, 048, `docs/briefs/b14/h-report.md`, `docs/questions/r10/GH.md` (H1-H4), and G8's tip `spike/b14-g8` @ d82bc4f.
**Scope:** the money paths (rent run, auto-invoice, owner invoice, receipt and reminder, the reports) and the `OwnerInvoiceLine.buildingId` schema line. The SMS, rename, refusal-wording and plan-limit items are out of scope except where they touch money. They don't.

## 1. Units that have a Building: amounts, postings, accounts, groupings, counts

**I found no change.** Every replaced site resolves to the same value when the Building is present:
- `unitBuildingId(u)` is `building?.id ?? buildingId`. Where the old code read `building!.id`, the result is identical (`auto-invoice.service.ts:128`, `owner-invoice.service.ts:212`, `outstanding.service.ts:202`, `overdue.service.ts:158,191`).
- `InvoiceController.ts:361,488,636-637` now uses the scalar `unit.buildingId`, which equals `building.id` whenever the relation resolves.
- `unitPlaceName` and `unitPlaceNamer` return `building.name` first. The namer makes no query when every Unit has a Building.
- The grouping keys in `outstanding.service.ts:206` and `OwnerProfileController.ts:172` are still the Building id. `byBuilding` totals, lease counts and the owner-summary rows don't change (de5ef38 keeps the owner-summary bucket as `{...unit.building}`, as selected).
- No amount, account key, posting plan or journal line changed. `src/services/books/**` is untouched. `planOwnerInvoiceJournal` and `postOwnerInvoiceIssued` already accepted `buildingId?: string | null`.
- Invoice counts are unchanged. The auto-invoice and owner-invoice selection logic is untouched. The bulk-run sort at `bulk-invoice-generate.service.ts:309-313` is the same `localeCompare` when both names exist.

**What the golden master (31/31) does not cover.** The demo seed has no Building-less Unit (ADR-028), so none of the new branches below runs. It also has none of these:
- a Unit whose `buildingId` points at a hard-deleted Building;
- a UtilityCharge whose Unit is gone;
- a Building whose name is empty;
- a manager-scoped owner invoice holding a null-Building line.

The 31/31 proves the no-op claim for existing data. It proves nothing about Plots.

## 2. Building-less Units: what they get now

| Path | Result | Severity |
|---|---|---|
| Auto-invoice (`auto-invoice.service.ts:128`) | Invoiced, `Invoice.buildingId = null` (already optional), synced to books with a null building dimension. | OK |
| Bulk rent run, preview and generate (`bulk-invoice-generate.service.ts:493,542`) | **Still throws.** See F1. | **HIGH** |
| Owner invoice (`owner-invoice.service.ts:212-213,435-437,491`) | Billed to the Owner holding the Unit on the first day (grouping is per Owner, unchanged). The line gets `buildingId: null` and `buildingName` = the Property's name, or "—". It posts to `OWNER_SERVICE_CHARGE_INCOME` with `unitId` and no building. | OK |
| Owner invoice, manager scope (`:96-98,556-558`, `ownerInvoiceVisibleWhere :91`) | A null-Building line is outside every scope, so a manager can't draft, issue, change or pay such an invoice. One whose lines are all null is invisible to managers. This is conservative and consistent. | OK |
| Receipt and reminder (`payment-receipt.service.ts:263`, `invoice-reminder.service.ts:327`) | The Property's name, or "—". | OK |
| Outstanding and overdue reports | Kept. Outstanding groups them per Property (`property:<id>`), so the by-Building rows still sum to the total. | OK, but see F5 |
| Rent collection report (`rent-collection.service.ts:59-63,137-169`) | Kept in `totals`, missing from `byBuilding`. See F3. | MEDIUM |
| Receivables subledger and occupancy report | Untouched `buildingId!` sites, probably throw. See F2. | MEDIUM |
| Utility rates (`utility-charge.service.ts:297` vs `bulk-invoice-generate.service.ts:448`, `UtilityChargeController.ts:136`) | Two answers. See F4. | MEDIUM |

**An owner invoice line with no `buildingId` breaks no uniqueness rule.** The only unique constraint is the Owner + `periodKey` one (`isUniqueViolation(err, "periodKey")`). `@@index([companyId, buildingId])` is not unique, and Mongo indexes nulls without conflict.

**It doesn't break a statement either.** `buildingName` stays a required String and is always filled. `pm-books-adapter.ts:442`, the catch-up re-post, passes the null through to the same plan.

**One ordering quirk (INFO).** `sortDraftLines` (`owner-invoice.service.ts:221-226`) sorts by `buildingName`, so a Plot line named by its Property interleaves alphabetically among the Buildings rather than sorting last as `unit-place.ts` promises. That changes `sortOrder` only, never an amount.

## 3. Report totals for existing data

I found no report total that changes for Units that have a Building:
- outstanding, overdue, rent-collection, property-owner-financials, occupancy-vacancy, tenant-history and the meter report change only the place name and the null-safety;
- `sortByUnit` (`unit-order.ts:23-40`) changes only the position of null names, and every caller passes a non-null name for existing data.

There are two edge cases outside the seed. They affect order only, never amounts (LOW, F6):
- **Orphaned utility charges.** `UtilityChargeController.ts:245` changed `""` to `"￿"`. A UtilityCharge whose Unit row no longer exists used to sort first within its period. It now sorts last.
- **Dangling Building references.** `PaymentController.ts:1222-1224` dropped the `lt.lease.unit.building` filter. A lease on a Unit whose `buildingId` points at a hard-deleted Building used to be excluded from the tenant payment context. It is now included, and named by its Property.

## 4. The optional field: can a write drop a Building that should be there?

**No.** There is exactly one write path, `tx.ownerInvoice.create({ lines: { create: lines } })` at `owner-invoice.service.ts:483`, and batch generation goes through it too (`:635`):
- Its `buildingId` comes from `loadDraftLines`, which re-reads the Unit from the database (`draftUnitSelect` holds both `buildingId` and `building.id`).
- The input type `CreateLineInput = { unitId, rate }` (`:385`) and `OwnerInvoiceValidation.ts` accept no `buildingId` from the client.
- `unitBuildingId` falls back to the scalar `buildingId` when the relation is null, so even a dangling reference is kept, not dropped.
- `buildingId` is null only when the Unit's own `buildingId` is null.
- The type system no longer forces the field. The guard is now the single write path. Anything that writes lines in future must go through `loadDraftLines`.

## 5. Collision with G8 (`spike/b14-g8` @ d82bc4f)

**`auto-invoice.service.ts` is the only file both branches change.** The two branches touch different lines, so I expect git to merge them cleanly:
- H's hunks are the import at line 6 and `buildingId` at line 128.
- G8's hunks are the date imports at lines 16-22 and `nowLocal` at lines 48-58.

**They don't collide in logic either.** G8 decides *which* billing period and leases are billed (the Company's business date). H decides only the building dimension on the Invoice it writes. Neither reads the other's value.

**One interaction, which is correct.** G8 makes runs bill months that were previously skipped (December), so with both applied there are more auto-invoices, and any Building-less leased Units among them get `buildingId: null` rather than a throw. That interaction is correct.

**Check before landing.** No hunk overlaps, so I expect no merge conflict. I couldn't confirm this read-only, so the integrator should run the check-without-merge (ADR-048) before landing.

## Findings

**F1 (HIGH): the bulk rent run still throws for any Company with a leased Building-less Unit.**
- **Where:** `bulk-invoice-generate.service.ts:493` and `:542`.
- **What:** `:493` casts `lease.unit as … & { building: NonNullable<…> }`, which is a `building!` in all but syntax. `:542` then reads `sortByUnit(rows, (r) => r.unit.building.name, …)`. The cast hides the null from tsc and from the `building!` grep. At run time, a Plot's `building` is null, so `.name` throws.
- **Effect:** `bulkGenerateInvoices` calls `getBulkInvoicePreview` (`:715`), so the company-wide run fails twice: the preview *and* the generate step return 500 for every lease, not just the Plot's. A manager-scoped run filters by `buildingId` and is unaffected. This is exactly H1's "If wrong" case, and the report says the rent run is fixed.
- **Fix:** drop the cast, type the row's `building` as nullable, and sort with `sortByUnitPlace` or `compareUnitPlaces`.
- **Also:** `:801` (`buildingId: lease.unit.buildingId!`) and `createLeaseInvoice`'s `buildingId: string` (`:567`) are type lies, but harmless at run time.
- **Cover:** add a unit test with a Building-less lease.
- No amount is affected. It is a crash, not a wrong figure.

**F2 (MEDIUM): `buildingId!` sites outside the 42 still assert on a money path.**
- **Receivables subledger (money path):** `books-subledgers.service.ts:205` builds `building.findMany({ where: { id: { in: [..units.map(u => u.buildingId!)] } } })`. A Plot with an open Invoice puts `null` into an ObjectId `in` list, which Prisma's validator is likely to reject. I didn't run it.
- **Occupancy report:** `occupancy.service.ts:84` reads `row.buildingId!` from a `groupBy` that yields a null group, then calls `building.findFirst({ where: { id: null } })`.
- **Further sites:**
  - `utility-building.service.ts:75`;
  - `utility-charge.service.ts:297` (see F4);
  - `UtilityChargeController.ts:304` (a manager guard, safe: null fails `includes`);
  - `accounting.service.ts:428` (safe: it yields `undefined`).
- **Why the grep missed them:** it searched for `building!`, not `buildingId!`.
- **Fix:** sweep `buildingId!` as well.

**F3 (MEDIUM): in the rent collection report, `byBuilding` doesn't sum to `totals` once a Plot exists.**
- **Where:** `rent-collection.service.ts:59-63,137-169`.
- **What:** `totals` and `periods` aggregate every lease in scope. `byBuilding` iterates Buildings only, and the `unitIds` branch now skips a null Building instead of throwing. So a Plot's expected and collected rent sits in the total with no row.
- **Effect on existing data:** none. It still contradicts H1(a), "kept in every report".
- **Fix:** add a per-Property row keyed with `unitPlaceKey`, as `outstanding.service.ts` does.

**F4 (MEDIUM): utility rates resolve two ways for a Building-less Unit.**
- **Two answers:**
  - The bulk preview (`bulk-invoice-generate.service.ts:448`) and the utility unit list (`UtilityChargeController.ts:136-137`) decide "no Building, no in-house rates" (`{}`).
  - `prepareUtilityCharge` (`utility-charge.service.ts:297`) calls `inHouseRatesForBuilding(companyId, null)`. There, a provider with an empty `assignedBuildingIds` "serves" every Building (`:60`), so a Plot gets the company-wide rate and a charge can be raised and billed.
- **Effect:** one screen says the Unit has no rate, and the charge path bills one. That isn't a defensible pair of figures.
- **Decision needed:** choose one rule, either that company-wide providers serve Plots or that they don't, and apply it in all three places. This is the owner's call. I'd lean to "company-wide serves Plots", since that is what `assignedBuildingIds: []` means.

**F5 (LOW): Property groups and Building-less rows carry `buildingId: null` and are told apart only by name.**
- **Where:** `outstanding.service.ts:219` (the `byBuilding` rows), `OwnerProfileController.ts:176` (the owner-summary buckets), and the row-level `buildingId` in overdue and outstanding.
- **What:** two Properties' Plots produce two rows that both have `buildingId: null`. A web table keyed or filtered by `buildingId` would merge or mis-key them. Totals are unaffected. No existing row is affected.
- **Fix:** expose the place key, or the `propertyId`.

**F6 (LOW): two ordering and inclusion changes are possible for data the seed lacks.**
- `UtilityChargeController.ts:245`: a UtilityCharge whose Unit is gone moves from first to last within its period.
- `PaymentController.ts:1222-1224`: a lease on a Unit with a dangling Building reference is now included in the tenant payment context.
- Neither changes an amount. Both are response changes under ADR-018 for data the report says doesn't exist, which is true of the seed and unverified for a live Company.

**F7 (INFO): two minor differences in the receipt and the owner-invoice order.**
- `payment-receipt.service.ts:263`: the old `|| "—"` also caught an empty Building name. `??` does not, so a Building named `""` now prints blank.
- `owner-invoice.service.ts:221-226`: see the ordering quirk in section 2.

## Verdict

**ACCEPTED WITH FINDINGS.** For every Unit that has a Building, the change is a no-op: no amount, posting, account, grouping, invoice count or report total moves, and making `OwnerInvoiceLine.buildingId` optional can't drop a Building through the one write path. G8 and H don't collide.

The work does not yet meet H1(a)'s purpose for Plots:
- **F1** leaves the bulk rent run returning 500 for the whole Company. It must be fixed before anyone relies on "a leased Plot no longer breaks the rent run".
- **F2** to **F4** should be closed in the same follow-up.

None of these is a money-correctness regression on existing data, which is why this is not REJECTED.
