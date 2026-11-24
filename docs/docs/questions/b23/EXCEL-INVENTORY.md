# Every place the system already moves a spreadsheet — item Z step (a)

19 November 2026. Measured from the code in `C:\dev\sukaan-wt\b15-int` (API) and
`C:\dev\sukaan-wt\b13-land-web` (web), not recalled.

## 1. Imports that exist today — three, and all three are ad-hoc

| site | path | how it works | what is wrong with it under item Z |
|---|---|---|---|
| **Tenants** | `app/dashboard/admin/tenants/_components/ExcelImportDialog.tsx` -> `POST /api/v1/admin/tenants/import` | The **browser** reads the file (`xlsx`), matches ~18 columns against a hardcoded alias table, validates, and posts a JSON array. | The template is a table of aliases buried in a dialog; validation lives in the browser, so the API trusts the client's shape. **No dry-run.** Rejects come back as a JSON `errors[]` array on screen, not as a file with a Reason column. |
| **Tenants, the write half** | `importTenantsBulk` in `src/controller/admin/tenant/TenantController.ts:613` | One `prisma.$transaction`, a loop of `tx.tenant.create` with a per-row `catch`. | **Goes raw to the database**, not through the tenant service. It is a second create path beside `createTenant` in the same file, so any rule added to the form is not added to the import. A partly-bad file **still commits** the good rows. |
| **Rent ledger** | `.../payments/bulk-record/_components/ImportRentLedgerButton.tsx` + `parseRentLedgerExcel.ts` | Reads a sheet in the browser and **pre-fills the bulk-record payment screen**; a human still presses Record. | **This is money arriving by spreadsheet**, which v1 rules out. It does not post by itself, so it may be defensible as form pre-fill — but that is the owner's call, not mine. |

Meter readings (`RecordReadingsSheet.tsx`) looks like a spreadsheet and is **not** one: the
`FileSpreadsheet` is an icon on a grid that posts to `/utility-charges/bulk`. No file is read.

## 2. Exports that exist today — nine writers, no two alike

**In the browser:**
- `report-kit.tsx` `downloadCsv` — hand-rolled CSV, correctly quoted. Used by account-balances,
  balance-sheet, profit-and-loss, expenses, stock-valuation, utility-profit.
- `exportRentCollectionExcel.ts` — `xlsx`.
- `exportMeterReadingsExcel.ts` — **`exceljs`**. One file, a whole second library.
- tenants `List.tsx` — `xlsx`. Duplicated in `building_manager/tenants/_components/List.tsx`.

**On the server:**
- `exportInventoryItemsCsv` (`InventoryController.ts:434`) — its own `csvEscape`.
- `exportPaymentsCsv` (platform payments) — `paymentsToCsv` in `platform-payment.service.ts`.
- `exportReportData` (`ReportsController.ts:213`) — `format=csv`.
- `adminReportCommunicationSmsExport` — streaming CSV, its own header/line pair.

## 3. What that adds up to

1. **Two spreadsheet libraries are installed** — `xlsx@^0.18.5` and `exceljs@^4.4.0`. One engine
   means one library. `xlsx` on npm is the abandoned SheetJS line and it is what currently **parses
   uploaded files**; `exceljs` is maintained. That is a decision, and it has a security side.
2. **Four CSV writers and two Excel writers** with no shared escaping, no shared number format and
   no shared currency rule. "Export shows what the screen shows" is unenforceable across six writers.
3. **Nobody writes a template.** Every import today is "guess my columns" — the tenant dialog's
   alias table is the closest thing to a template and it is not downloadable.
4. **No import is attributable.** None of the three records who uploaded what, or when.
5. **No module switch touches any of this.** Off-means-gone does not cover a single export route or
   the tenants import today.
6. **Nothing is spreadsheet-formula-safe.** A tenant named `=HYPERLINK(...)` exports as a live
   formula in Excel from all six writers.
