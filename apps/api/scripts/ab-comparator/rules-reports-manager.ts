/*
 * THE NORMALISATION ALLOWLIST for M2 worker `m2-reports-manager` - the 23 read routes of the group
 * `manager/reports`.
 *
 * It started EMPTY and was filled only with pointers this lane's own recording run produced, under
 * the standing rule about rules: a rule written before the difference is seen is a guess, and a rule
 * that matches nothing FAILS the run (run.ts's `staleRules`).
 *
 * WHAT THIS FILE MAY NOT CONTAIN: a money pointer. Money is never normalised and never compared
 * within an epsilon; its pointers are in scripts/m2/money-pointers-reports-manager.json.
 *
 * WHAT IS NOT HERE, AND WHY THAT IS A STATEMENT. Nine of the 23 routes answer 500 on the PostgreSQL
 * side, so no id of theirs was ever seen on both sides and there is no rule for any of them. When
 * those routes are fixed, THEIR IDS WILL ARRIVE AS UNDECLARED DIFFERENCES and the rules will have to
 * be generated then. An absent rule here is not a route with nothing to normalise.
 */
import type { NormalisationRule } from "./normalisation";

const R = "/api/v1/manager/reports";
const READ_FROM_THE_DATA =
  "The model was read out of the data by scripts/m2/generate-resolve-id-rules.mjs: the MongoDB side's value at this pointer is the _id of a document in that collection and of no other.";

export const REPORTS_MANAGER_RULES: NormalisationRule[] = [
  // ---- THE resolve-id RULES, GENERATED, WITH EVERY MODEL READ OUT OF THE DATA ------------------
  // 14 rule(s), 0 pointer(s) a person had to decide - and then ONE the generator got half right,
  // which is the first rule under "overdue" below.
  { kind: "resolve-id", route: `${R}/account-statement`, pointer: "/data/account/id", model: "Account", reason: `The id of the Account the statement is of. ${READ_FROM_THE_DATA}` },
  { kind: "resolve-id", route: `${R}/maintenance-summary`, pointer: "/data/topBuildings/[]/buildingId", model: "Building", reason: `The id of a Building in the top-buildings list. ${READ_FROM_THE_DATA}` },
  { kind: "resolve-id", route: `${R}/occupancy`, pointer: "/data/snapshot/buildings/[]/buildingId", model: "Building", reason: `The id of a Building in the occupancy snapshot. ${READ_FROM_THE_DATA}` },
  { kind: "resolve-id", route: `${R}/occupancy-vacancy`, pointer: "/data/rows/[]/id", model: "Unit", reason: `The id of a Unit: one row per unit the scope admits. ${READ_FROM_THE_DATA}` },
  { kind: "resolve-id", route: `${R}/outstanding`, pointer: "/data/byBuilding/[]/buildingId", model: "Building", reason: `The id of a Building in the by-building totals. ${READ_FROM_THE_DATA}` },
  { kind: "resolve-id", route: `${R}/outstanding`, pointer: "/data/byLease/[]/buildingId", model: "Building", reason: `The id of the Building a lease's unit stands in. ${READ_FROM_THE_DATA}` },
  { kind: "resolve-id", route: `${R}/outstanding`, pointer: "/data/byLease/[]/leaseId", model: "Lease", reason: `The id of a Lease with an outstanding balance. ${READ_FROM_THE_DATA}` },
  { kind: "resolve-id", route: `${R}/tenant-history`, pointer: "/data/leases/[]/id", model: "Lease", reason: `The id of one of the tenant's Leases. ${READ_FROM_THE_DATA}` },
  { kind: "resolve-id", route: `${R}/tenant-history`, pointer: "/data/recentPayments/[]/id", model: "FinancialPayment", reason: `The id of one of the tenant's 20 most recent FinancialPayments. ${READ_FROM_THE_DATA}` },
  { kind: "resolve-id", route: `${R}/tenant-history`, pointer: "/data/tenant/id", model: "Tenant", reason: `The id of the Tenant the history is of. ${READ_FROM_THE_DATA}` },
  { kind: "resolve-id", route: `${R}/tenant-statement`, pointer: "/data/tenant/id", model: "Tenant", reason: `The id of the Tenant the statement is of. ${READ_FROM_THE_DATA}` },

  /*
   * ---- GET /reports/overdue: A FIELD THAT HOLDS TWO KINDS OF ID, AND A LIST WITH NO ORDER ------
   *
   * `/data/rows/[]/scheduleId` IS NOT ONE KIND OF ID. A row built from an overdue INVOICE carries
   * `scheduleId: inv.id` (services/report/overdue.service.ts:144) and a row built from an overdue
   * RENT SCHEDULE carries `scheduleId: s.id` (:172). The generator sampled six ids, all six were
   * invoices, and it wrote `model: "Invoice"` - which then reported every schedule row as "resolves
   * to a RentSchedule, declared to be an Invoice". Measured on this lane's run: hassan's 22 rows are
   * 6 invoices and 16 schedules, sahra's 11 are 5 and 6. `models` says ONE OF THESE; each id is
   * still resolved through legacy_id and must still denote the same record.
   */
  {
    kind: "resolve-id",
    route: `${R}/overdue`,
    pointer: "/data/rows/[]/scheduleId",
    // TICKET 66: the branch spelled a list as `model: "Invoice", models: [...]`; main's resolve-id takes the
    // list in `model` itself (normalisation.ts, the same check: one of these models AND legacy_id equal).
    model: ["Invoice", "RentSchedule"],
    reason:
      "The id of the overdue thing the row is built from: an Invoice on an invoice row, a RentSchedule on a schedule row (overdue.service.ts:144, :172). One response field, two kinds of row id - resolved through legacy_id either way, so a row naming a DIFFERENT invoice or schedule is still a difference.",
  },
  { kind: "resolve-id", route: `${R}/overdue`, pointer: "/data/rows/[]/leaseId", model: "Lease", reason: `The id of the Lease the overdue row belongs to. ${READ_FROM_THE_DATA} (The handler writes \`inv.leaseId ?? inv.id\`, so an invoice with no lease would put an INVOICE id here; no row of this fixture does, and one that did would be reported.)` },
  { kind: "resolve-id", route: `${R}/overdue`, pointer: "/data/rows/[]/buildingId", model: "Building", reason: `The id of the Building the overdue unit stands in. ${READ_FROM_THE_DATA}` },
  /*
   * THE NARROWING, UNDER THE OWNER'S RULING OF 26 NOVEMBER: "Stop comparing (order) on a list whose
   * ORDER BY does not totally order it. If the old system's order was arbitrary, comparing it is
   * comparing noise - and an oracle that fails on noise teaches people to ignore it."
   *
   * Both queries behind this list are `orderBy: { dueDate: "asc" }` (overdue.service.ts:81, :119)
   * and the rows are then concatenated, invoices first. MEASURED on this lane's run, with every id
   * resolved through legacy_id:
   *
   *     hassan, both buildings        22 rows, 2 distinct dueDates   22 of 22 members in common    2 of 22 in the same position
   *     hassan, one building          14 rows, 2 distinct dueDates   14 of 14 members in common    1 of 14 in the same position
   *     sahra  (two requests)         11 rows, 3 distinct dueDates   11 of 11 members in common    5 of 11 in the same position
   *
   * Twenty-two rows on two due dates is not an order, it is two heaps. So the comparison here is
   * narrowed to MEMBERSHIP: sorted by the RESOLVED id and then compared record for record, so a
   * missing row, an extra row, or a row whose amounts differ is still a difference. `reportOrder` is
   * deliberately NOT set. What is given up is the sequence, which neither engine promised; nothing
   * in this list is paged (no skip, no take), so membership cannot be cut differently by the order.
   * The application defect it leaves standing - an overdue report whose rows shuffle between
   * requests - is reported as a finding; the fix is an id tiebreak.
   */
  {
    kind: "sort-array",
    route: `${R}/overdue`,
    pointer: "/data/rows",
    by: "scheduleId",
    reason:
      "NARROWED TO MEMBERSHIP under the owner's ruling on order. `orderBy: { dueDate: \"asc\" }` over 22 rows sharing 2 due dates is not a total order: 22 of 22 members in common and 2 of 22 in the same position. Sorted by the RESOLVED row id, then compared record for record; unpaged, so the order cannot change which rows are returned.",
  },

  /*
   * ---- GET /reports/communication/sms-export: THE CSV, READ AS ROWS -----------------------------
   *
   * The body is `text/csv` and its first column is the SmsMessage id. run.ts now reads a CSV body
   * as `{ "(csv)": [{header: value}] }`, so the id resolves like any other and every other column is
   * compared exactly. The model was read by hand out of the handler rather than by the generator,
   * which only sees JSON: `streamSmsExportRows` selects from `prisma.smsMessage`
   * (services/communication/communication-report.service.ts:382).
   */
  {
    kind: "resolve-id",
    route: `${R}/communication/sms-export`,
    // TICKET 66 FOLLOW-UP: was "/(csv)/[]/id" - named a stale rule by the pass-a report; main reads a CSV body as
    // { "(csv)": { rows: [...] } }, and derive-resolve-id-rules.mjs derived this pointer from that report.
    pointer: "/(csv)/rows/[]/id",
    model: "SmsMessage",
    reason: "The first column of the CSV export: the SmsMessage's own id (communication-report.service.ts:382 reads prisma.smsMessage). Resolved through legacy_id, so an export naming a different message is still a difference.",
  },
  // ---- TICKET 66 FOLLOW-UP: derived by derive-resolve-id-rules.mjs from findings/M2-port66-followup-1202/reports-manager/pass-a/comparator-report-run1.json, not hand-written.
  { kind: "resolve-id", route: "/api/v1/manager/reports/building-performance", pointer: "/data/[]/buildingId", model: "Building", reason: "5 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/reports/expense-analysis", pointer: "/data/byBuilding/[]/buildingId", model: "Building", reason: "5 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/reports/expense-analysis", pointer: "/data/byCategory/[]/categoryId", model: "ExpenseCategory", reason: "12 id(s) on this route; every PostgreSQL value resolves through legacy_id to the ExpenseCategory row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/reports/expenses", pointer: "/data/byCategory/[]/categoryId", model: "ExpenseCategory", reason: "14 id(s) on this route; every PostgreSQL value resolves through legacy_id to the ExpenseCategory row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/reports/expenses", pointer: "/data/rows/[]/id", model: "Expense", reason: "36 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Expense row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/reports/maintenance-costs", pointer: "/data/byBuilding/[]/buildingId", model: "Building", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/reports/maintenance-costs", pointer: "/data/byCategory/[]/categoryId", model: "ExpenseCategory", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the ExpenseCategory row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/reports/maintenance-costs", pointer: "/data/rows/[]/id", model: "Expense", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Expense row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/reports/stock-valuation", pointer: "/data/items/[]/batches/[]/batchId", model: "StockBatch", reason: "68 id(s) on this route; every PostgreSQL value resolves through legacy_id to the StockBatch row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/reports/utility-profit", pointer: "/data/rows/[]/buildingId", model: "Building", reason: "74 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },

  /*
   * ---- TICKET 58 TIE RULE (reports-tie rerun, 2 Dec 2026): one of the two routes both report
   * lanes were parked on (M2-port66-followup-1202 README, Parked item 3). The PR #43 precedent: the
   * handler's own ORDER BY key is declared as `tiesBy`, the order is still reported, and rows tied
   * on that key are compared AS A SET (tiedOrder, normalisation.ts), because the handler never
   * asked for an order inside a tie and each engine breaks it its own way. The product is
   * untouched; the response is not paged, so no tie group is cut.
   *
   * The OTHER parked route takes NO sort rule. stock-valuation /data/items was characterised on
   * the lane copy (ties-measurement.txt next to the pass reports): its sort (kind,
   * name.localeCompare, itemId - stock-valuation-rules.ts:157-162) admits a cross-engine tie ONLY
   * when two items share a (kind, name), and the fixture's 7 item names are all distinct, so both
   * arms order identically and a tiesBy here would never tie - the comparator itself named exactly
   * that rule stale when it was tried (admin-reports record phase). Its differences were id
   * SPELLINGS alone; the resolve-id rule for /data/items/[]/itemId is the whole fix.
   */
  // Derived by derive-resolve-id-rules.mjs from findings/M2-reports-tie-1202/reports-manager/derive-input/
  // comparator-report-run1.json (derive-output.txt next to it). The handler can also emit orphan FinancialPayment
  // rows at this pointer (rent-collection-report.service.ts:222), but the fixture holds 0 orphan payments
  // (ties-measurement.txt), so FinancialPayment was never seen here and is not declared: a rule names only what
  // the data showed.
  { kind: "resolve-id", route: `${R}/rent-collection`, pointer: "/data/rows/[]/id", model: "Invoice", reason: "198 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Invoice row the MongoDB side names." },
  // POLYMORPHIC (the m2-accounting precedent): a SUPPLY item is an InventoryItem and a SHOP_PRODUCT item is a
  // SaleProduct (stock.service.ts:182,198). derive-resolve-id-rules.mjs refuses a two-model pointer by design, so
  // this was measured by hand on the same derive-input report (itemid-models-probe.txt next to it).
  {
    kind: "resolve-id",
    route: `${R}/stock-valuation`,
    pointer: "/data/items/[]/itemId",
    model: ["InventoryItem", "SaleProduct"],
    reason:
      "All 42 PostgreSQL values at this pointer resolve through legacy_id to the row the MongoDB side names - 18 as InventoryItem, 24 as SaleProduct, 0 unresolved, 0 mismatched (derive-input/itemid-models-probe.txt).",
  },
  {
    kind: "sort-array",
    route: `${R}/rent-collection`,
    pointer: "/data/rows",
    by: "id",
    reportOrder: true,
    tiesBy: ["date", "source", "month"],
    reason:
      "TICKET 58 (PR #43 precedent; key widened on PR #51 review, 3 Dec). The handler sorts rows in JavaScript by `date` desc ALONE (rent-collection-report.service.ts:246), a STABLE sort over the concatenation of an invoice read ordered by periodStartDate desc alone and an orphan-payment read ordered by paidAt desc alone, payments appended AFTER invoices. So within a date tie the order is NOT wholly engine-arbitrary: invoice rows precede payment rows, and invoice rows arrive in periodStartDate desc order; ONLY rows tied on all of (date, source, month) fall to engine order - month is calendarMonthKey(periodStartDate) (:199), the row's own image of the inner sort key. tiesBy names exactly that remainder, so a PostgreSQL arm that lost the periodStartDate desc orderBy, or sorted payments before invoices, is STILL a difference. The parked pass (M2-port66-followup-1202/reports-manager/pass-b) showed every one of this route's 2,453 differences at /data/rows/N/*; the tie measurement on this rerun's lane copy is ties-measurement.txt next to the pass reports. Sorted on both sides by the RESOLVED row id, so a wrong member is still a difference and every field of every member, money included, is compared exactly; the order is still reported, with rows tied on the full key compared AS A SET. The product is untouched; nothing is paged, so no tie group is cut.",
  },
];
