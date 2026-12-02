/*
 * M2 WORKER `m2-financial-admin` — THE MONEY LANE'S COMPARATOR LANE.
 *
 * The 28 read routes of admin/financial: accounts, payment methods, bank deposits, tenant invoices
 * and their reminder and waafi-status reads, tenant payments and their receipt read, the tenant
 * payment context, in-house utility charges and their report, owner invoices and owner invoice
 * payments with their draft, preview, KPI and message-context reads, and the owner payments
 * register. The owner's own words are why this group exists: "then the money routes, which is where
 * the comparator earns everything."
 *
 * It lives in its own module beside lanes.ts, as m2-core-admin established, so that adding a lane
 * cannot edit M1c's or m2-core-manager's declarations by accident.
 *
 * THE PLAN IS BUILT FROM THE MONGODB SIDE'S OWN ROWS, never from a chosen sample: every Account,
 * every Invoice, every FinancialPayment, every OwnerInvoice, every OwnerInvoicePayment and every
 * Tenant in the fixture is asked about, one request each. Adding an invoice to the source adds
 * requests. The TWO declared reductions are in RECORDS and never in ROUTES, and each says why.
 *
 * WHAT THIS LANE PUTS TO BOTH SIDES THAT NO EARLIER LANE DID:
 *
 *   1. PAGE 2. Six of these reads take skip/take, and NOT ONE of them orders by a total key:
 *      `invoiceDate desc` alone, `createdAt desc` alone, `[periodEnd desc, createdAt desc]`,
 *      `[paidAt desc, createdAt desc]`, `[periodStart desc, invoiceNumber desc]`, `name asc`. Where
 *      the leading key ties, the engine decides, and a page boundary that falls inside a tie makes
 *      page 2 A DIFFERENT PAGE rather than the same rows rearranged. m2-core-manager found this on
 *      an id-ordered list; here the cause is the absence of a tiebreak rather than the presence of
 *      an id, and the consequence is identical. So page 1 AND page 2 are compared for all six.
 *   2. THE `ownerId` QUERY PARAMETER, which is validated as a 24-character hex ObjectId
 *      (validation/admin/financial/OwnerInvoiceValidation.ts:9) and therefore CANNOT be a cuid.
 *      The plan declares it in MongoDB ids like any other id, run.ts resolves it per side, and the
 *      PostgreSQL side is handed its own cuid - which is exactly the request a ported front end
 *      would make. If that refuses where MongoDB answers, that is a port defect and this is how it
 *      is seen rather than reasoned about.
 */
import type { Lane, LogicalRequest, PlanContext } from "./lanes";
import { RULES as FINANCIAL_RULES, MONEY as FINANCIAL_MONEY } from "./rules-financial-admin";

const id = (v: unknown) => String(v);

/** `YYYY-MM` of a date the source holds, so a month parameter is taken from the data. */
function monthKeyOf(value: unknown): string | null {
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * The models whose MongoDB collection name is NOT the model name, read out of the MongoDB client's
 * OWN DMMF rather than typed here. `Property` is stored in `core_properties`, `Person` in
 * `core_persons`, `Entitlement` in `platform_entitlements`, and a `countDocuments` on a collection
 * that does not exist answers 0 rather than erroring - so a name typed by hand would have compared
 * an empty side quietly and the starting-point assertion would have failed on a number that was
 * never about the data.
 */
function mongoCollectionsOf(models: readonly string[]): Record<string, string> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Prisma } = require("@prisma/client") as { Prisma: { dmmf: { datamodel: { models: Array<{ name: string; dbName?: string | null }> } } } };
  const out: Record<string, string> = {};
  for (const m of Prisma.dmmf.datamodel.models) {
    if (!models.includes(m.name)) continue;
    if (m.dbName && m.dbName !== m.name) out[m.name] = m.dbName;
  }
  return out;
}

/*
 * THE FIXTURE MODELS: the 50 tables this lane migrates that carry a `legacy_id`, in
 * scripts/m2/model-set-financial-admin.json's own order. The two derived join tables of that set
 * (UserUtilityCompany, UtilityCompanyBuilding) are NOT here: they have no `legacy_id` column, so
 * the comparator's id resolution cannot select one, and a join row has no MongoDB ancestor to
 * resolve to. Their row counts are asserted by the migration gate instead.
 */
export const FINANCIAL_FIXTURE_MODELS = [
  "SubscriptionPlan",
  "Company",
  "User",
  "Person",
  "SubscriptionPlanVersion",
  "SubscriptionFeatureDefinition",
  "SubscriptionPlanFeature",
  "CompanyMembership",
  "CompanySettings",
  "CompanySmsSettings",
  "CompanyWhatsAppSettings",
  "EmailTemplate",
  "Entitlement",
  "Property",
  "Facility",
  "Building",
  "Supplier",
  "UtilityCompany",
  "Account",
  "CompanyWaafiPaySettings",
  "AccountTransaction",
  "BankDeposit",
  "BooksSettings",
  "LedgerAccount",
  "ExpenseCategory",
  "UnitType",
  "Unit",
  "Tenant",
  "Lease",
  "LeaseTenant",
  "RentSchedule",
  "Invoice",
  "PaymentMethod",
  "FinancialPayment",
  "Ownership",
  "ManagementMandate",
  "OwnerInvoice",
  "OwnerInvoiceLine",
  "OwnerLedgerTransaction",
  "OwnerInvoicePayment",
  "JournalEntry",
  "JournalLine",
  "PostingFailure",
  "PmBuildingAttachment",
  "RentalProfile",
  "RentalUnit",
  "UtilityCustomer",
  "UtilityBill",
  "UtilityCharge",
  "WaafiPayTransaction",
] as const;

const R = "/api/v1/admin/financial";

async function plan(ctx: PlanContext): Promise<LogicalRequest[]> {
  const out: LogicalRequest[] = [];
  const all = async (collection: string, sort: Record<string, 1 | -1>) =>
    ctx.db.collection(collection).find({}).sort(sort).toArray();

  const accounts = await all("Account", { _id: 1 });
  const invoices = await all("Invoice", { _id: 1 });
  const payments = await all("FinancialPayment", { _id: 1 });
  const ownerInvoices = await all("OwnerInvoice", { _id: 1 });
  const ownerInvoicePayments = await all("OwnerInvoicePayment", { _id: 1 });
  const tenants = await all("Tenant", { _id: 1 });
  const users = await all("User", { email: 1 });
  const utilityCharges = await all("UtilityCharge", { _id: 1 });

  // ---- the three unparameterised company lists --------------------------------------------
  out.push({
    route: `${R}/accounts`,
    name: "the company's Cash & Bank accounts",
    template: `${R}/accounts`,
    reason:
      "MONEY ON A READ ROUTE: Account.balance and Account.openingBalance are ruled MONEY and are compared exactly. It also exercises `COMPANY_BOOK` (services/books/books.service.ts:63), which is `{ OR: [{ bookRef: null }, { bookRef: { isSet: false } }] }` - a MongoDB-only `isSet` filter, which is the shape M1c found 500ing on PostgreSQL.",
  });
  out.push({
    route: `${R}/payment-methods`,
    name: "the company's payment methods",
    template: `${R}/payment-methods`,
    reason: "The list every payment is taken through, ordered by name: a collation comparison as well as a content one.",
  });
  out.push({
    route: `${R}/bank-deposits`,
    name: "the company's bank deposits",
    template: `${R}/bank-deposits`,
    reason: "MONEY: BankDeposit.amount is ruled MONEY. The read joins both the from- and the to-Account, so two Account ids are resolved per row.",
  });

  // ---- every Account, one request each -----------------------------------------------------
  for (const a of accounts) {
    out.push({
      route: `${R}/accounts/:accountId`,
      name: `account ${String(a.name)}`,
      template: `${R}/accounts/{Account:${id(a._id)}}`,
      reason:
        "Every Account in the fixture, one request each. MONEY, and the heaviest money read on the group: it includes the 50 most recent AccountTransactions, each with a ruled `amount` and `balanceAfter`, under `orderBy: { createdAt: 'desc' }, take: 50` - so the ORDER decides WHICH 50 rows are in the answer, not merely their sequence.",
    });
  }

  // ---- the KPI reads: aggregates over money, where a wrong total hides easily ---------------
  out.push({
    route: `${R}/invoices/kpis`,
    name: "the tenant invoice KPIs",
    template: `${R}/invoices/kpis`,
    reason: "MONEY AS AN AGGREGATE: billed, collected and outstanding over every invoice. An aggregate is where one wrong row disappears, which is why it is compared as well as the rows.",
  });
  out.push({
    route: `${R}/owner-invoices/kpis`,
    name: "the owner invoice KPIs",
    template: `${R}/owner-invoices/kpis`,
    reason: "MONEY AS AN AGGREGATE over OwnerInvoice.totalAmount, .paidAmount and .balance, including the overdue split.",
  });
  out.push({
    route: `${R}/waafipay/availability`,
    name: "whether WaafiPay is configured",
    template: `${R}/waafipay/availability`,
    reason:
      "The one read of CompanyWaafiPaySettings. It decrypts stored credentials locally and makes no HTTP call, so it is a pure read of a table whose columns include three identifiers issued by WaafiPay that are carried across untouched.",
  });

  // ---- the six PAGED lists: page 1 AND page 2 ----------------------------------------------
  const paged: Array<{ route: string; path: string; why: string }> = [
    { route: `${R}/invoices`, path: `${R}/invoices`, why: "`orderBy: { invoiceDate: 'desc' }` and nothing else: a day with several invoices is a tie the engine breaks, and the page boundary can fall inside it." },
    { route: `${R}/payments`, path: `${R}/payments`, why: "`orderBy: { createdAt: 'desc' }` and nothing else." },
    { route: `${R}/utility-charges`, path: `${R}/utility-charges`, why: "`orderBy: [{ periodEnd: 'desc' }, { createdAt: 'desc' }]`, and 175 charges share very few periods." },
    { route: `${R}/owner-invoices`, path: `${R}/owner-invoices`, why: "`orderBy: [{ periodStart: 'desc' }, { invoiceNumber: 'desc' }]`." },
    { route: `${R}/owner-invoice-payments`, path: `${R}/owner-invoice-payments`, why: "`orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }]`." },
    { route: `${R}/owner-payments`, path: `${R}/owner-payments`, why: "`orderBy: { name: 'asc' }` over owners, each with its last 5 ledger transactions under `[{ createdAt: 'desc' }, { id: 'desc' }]` - an ID TIEBREAK, so a tie in createdAt is broken by a cuid on one side and an ObjectId on the other, and `take: 5` turns that into WHICH FIVE." },
  ];
  for (const p of paged) {
    out.push({ route: p.route, name: `${p.path} default paging`, template: p.path, reason: `The list read as a screen asks for it. ${p.why}` });
    out.push({
      route: p.route,
      name: `${p.path} page 2 limit 5`,
      template: `${p.path}?page=2&limit=5`,
      reason: `PAGE 2, WHICH IS THE FINDING: ${p.why} skip/take are translated by the database, so a boundary inside a tie makes page 2 a DIFFERENT PAGE rather than the same rows in another order.`,
    });
    out.push({
      route: p.route,
      name: `${p.path} page 1 limit 5`,
      template: `${p.path}?page=1&limit=5`,
      reason: "Page 1 of the same paging, so that page 1 and page 2 together can be read as a sequence rather than as two unrelated answers.",
    });
  }

  // ---- every tenant Invoice, one request each ----------------------------------------------
  for (const inv of invoices) {
    out.push({
      route: `${R}/invoices/:invoiceId`,
      name: `invoice ${String(inv.invoiceNumber)}`,
      template: `${R}/invoices/{Invoice:${id(inv._id)}}`,
      reason:
        "EVERY invoice in the fixture, one request each: eight ruled money Floats on Invoice itself (totalAmount, rentAmount, securityDepositAmount, waterAmount, electricityAmount, wasteAmount, paidAmount, balance), its payments with their five allocation splits, and its utility charges with their readings and rates.",
    });
  }

  // ---- every tenant Payment, one request each ----------------------------------------------
  for (const p of payments) {
    out.push({
      route: `${R}/payments/:paymentId`,
      name: `payment ${String(p.receiptNumber ?? id(p._id))}`,
      template: `${R}/payments/{FinancialPayment:${id(p._id)}}`,
      reason:
        "EVERY payment in the fixture, one request each: `amount`, `billedAmount`, `discountValue` and the five allocation splits are all ruled money, and the read also composes in the owner accounts and any WaafiPay refund metadata.",
    });
  }

  // ---- every Tenant's payment context -------------------------------------------------------
  for (const t of tenants) {
    out.push({
      route: `${R}/tenants/:tenantId/payment-context`,
      name: `payment context of tenant ${String(t.displayName ?? id(t._id))}`,
      template: `${R}/tenants/{Tenant:${id(t._id)}}/payment-context`,
      reason:
        "EVERY tenant, one request each. It is the screen a payment is taken on, so its money has to be right: the tenant's open invoices with their balances, computed by `computeOutstandingBulk`. Its `openInvoices` array has NO orderBy at all and is returned verbatim, so its order is whatever the engine gives - compared in order, and declared if it differs.",
    });
  }

  // ---- every OwnerInvoice and every OwnerInvoicePayment -------------------------------------
  for (const oi of ownerInvoices) {
    out.push({
      route: `${R}/owner-invoices/:ownerInvoiceId`,
      name: `owner invoice ${String(oi.invoiceNumber)}`,
      template: `${R}/owner-invoices/{OwnerInvoice:${id(oi._id)}}`,
      reason:
        "EVERY owner invoice, one request each: totalAmount, paidAmount and balance are ruled MONEY, its lines carry a ruled `rate` and `amount` each, its payments carry three more, and the owner's running balance is read through OwnerLedgerTransaction - whose own `[{ createdAt: 'desc' }, { id: 'desc' }]` is an id tiebreak.",
    });
    out.push({
      route: `${R}/owner-invoices/:ownerInvoiceId/message-context`,
      name: `message context of owner invoice ${String(oi.invoiceNumber)}`,
      template: `${R}/owner-invoices/{OwnerInvoice:${id(oi._id)}}/message-context`,
      reason: "EVERY owner invoice's message context: the rendered figures an owner is actually sent, which is money leaving the system as text.",
    });
  }
  for (const p of ownerInvoicePayments) {
    out.push({
      route: `${R}/owner-invoice-payments/:paymentId`,
      name: `owner invoice payment ${String(p.receiptNumber ?? id(p._id))}`,
      template: `${R}/owner-invoice-payments/{OwnerInvoicePayment:${id(p._id)}}`,
      reason: "EVERY owner invoice payment, one request each: `amount`, `invoiceBalanceAfter` and `ownerBalanceAfter` are ruled MONEY - two of them are BALANCES AFTER THE FACT, so a wrong one is a wrong statement of history.",
    });
    out.push({
      route: `${R}/owner-invoice-payments/:paymentId/message-context`,
      name: `receipt message context of owner payment ${String(p.receiptNumber ?? id(p._id))}`,
      template: `${R}/owner-invoice-payments/{OwnerInvoicePayment:${id(p._id)}}/message-context`,
      reason: "EVERY owner payment's receipt context: the receipt an owner is sent.",
    });
  }

  // ---- the owner-scoped reads, with the ownerId QUERY PARAMETER -----------------------------
  const owners = users.filter((u) => u.role === "PROPERTY_OWNER" && u.isDeleted !== true);
  const ownerInvoiceMonths = [...new Set(ownerInvoices.map((o) => monthKeyOf(o.periodStart)).filter((m): m is string => !!m))].sort();
  const month = ownerInvoiceMonths[ownerInvoiceMonths.length - 1] ?? "2026-10";
  for (const o of owners) {
    out.push({
      route: `${R}/owner-invoices/draft`,
      name: `owner invoice draft for ${String(o.email)} in ${month}`,
      template: `${R}/owner-invoices/draft?ownerId={User:${id(o._id)}}&month=${month}`,
      reason:
        "THE `ownerId` QUERY PARAMETER, WHICH IS VALIDATED AS A 24-CHARACTER HEX ObjectId (OwnerInvoiceValidation.ts:9, `ownerId: objectId` and required here). The PostgreSQL side is handed its own cuid, exactly as a ported front end would send it. The month is taken from the fixture's own owner invoices rather than chosen. Every owner in the fixture, one request each.",
    });
    out.push({
      route: `${R}/owner-invoices`,
      name: `owner invoices of ${String(o.email)}`,
      template: `${R}/owner-invoices?ownerId={User:${id(o._id)}}`,
      reason: "The same list read, filtered by the same ObjectId-validated `ownerId`: the filter, not only the validator.",
    });
    out.push({
      route: `${R}/owner-invoices/kpis`,
      name: `owner invoice KPIs of ${String(o.email)}`,
      template: `${R}/owner-invoices/kpis?ownerId={User:${id(o._id)}}`,
      reason: "MONEY AS AN AGGREGATE, scoped to one owner through the ObjectId-validated `ownerId`.",
    });
    out.push({
      route: `${R}/owner-invoice-payments`,
      name: `owner invoice payments of ${String(o.email)}`,
      template: `${R}/owner-invoice-payments?ownerId={User:${id(o._id)}}`,
      reason: "The owner's own receipts, through the same validated parameter.",
    });
  }
  out.push({
    route: `${R}/owner-invoices/generate/preview`,
    name: `owner invoice generation preview for ${month}`,
    template: `${R}/owner-invoices/generate/preview?month=${month}`,
    reason:
      "MONEY BEFORE IT EXISTS: what the system WOULD bill every owner for that month, computed from Ownership, ManagementMandate, the pm unit scope, RentalProfile and UnitType's serviceChargeRate. A difference here is money that would be billed differently after the port.",
  });

  // ---- the tenant invoice generation preview -----------------------------------------------
  const invoiceMonths = [...new Set(invoices.map((i) => monthKeyOf(i.invoiceDate)).filter((m): m is string => !!m))].sort();
  const bulkMonth = invoiceMonths[invoiceMonths.length - 1] ?? month;
  const [by, bm] = bulkMonth.split("-").map(Number);
  const periodStart = `${bulkMonth}-01`;
  const periodEnd = new Date(Date.UTC(by, bm, 0)).toISOString().slice(0, 10);
  out.push({
    route: `${R}/invoices/bulk-generate/preview`,
    name: `bulk invoice preview for ${bulkMonth}, utilities in the same period`,
    template: `${R}/invoices/bulk-generate/preview?periodStart=${periodStart}&periodEnd=${periodEnd}&utilitiesPeriod=SAME_AS_RENT`,
    reason:
      "MONEY BEFORE IT EXISTS, for tenants: every active lease's rent, deposit status and pending utility charges for the period, which is what a bulk run would invoice. The period is taken from the fixture's own invoice dates.",
  });
  out.push({
    route: `${R}/invoices/bulk-generate/preview`,
    name: `bulk invoice preview for ${bulkMonth}, utilities in the previous month`,
    template: `${R}/invoices/bulk-generate/preview?periodStart=${periodStart}&periodEnd=${periodEnd}&utilitiesPeriod=PREVIOUS_MONTH`,
    reason: "The same preview under the other utilities-period mode, because the mode decides WHICH utility charges are picked up and that selection is a database query.",
  });

  // ---- the utility charge sheet and the meter report ----------------------------------------
  out.push({
    route: `${R}/utility-charges/units`,
    name: "the occupied-unit meter sheet",
    template: `${R}/utility-charges/units`,
    reason:
      "MONEY AND A MongoDB-ONLY FILTER TOGETHER: each occupied unit's in-house rate and last readings, selected with `nullOrUnset(\"invoiceId\")` (utils/mongo-filters.ts:14), which is `{ isSet: false }` on MongoDB. The list has no `orderBy` and is sorted in JavaScript, so its order is the same on both sides by construction - which is worth comparing precisely because it SHOULD be.",
  });
  const chargeTypes = [...new Set(utilityCharges.map((c) => String(c.type)))].sort();
  const chargeMonths = [...new Set(utilityCharges.map((c) => monthKeyOf(c.periodEnd)).filter((m): m is string => !!m))].sort();
  const reportMonth = chargeMonths[chargeMonths.length - 1] ?? bulkMonth;
  for (const type of chargeTypes) {
    out.push({
      route: `${R}/utility-charges/report`,
      name: `meter report ${type} ${reportMonth}`,
      template: `${R}/utility-charges/report?type=${type}&month=${reportMonth}`,
      reason: `MONEY PER UNIT OF MEASURE: every unit's reading, consumption, tariff and charge for ${type} in ${reportMonth}. One request per charge type the fixture actually holds, and the month is taken from the charges themselves.`,
    });
  }

  // ---- THE TWO DECLARED REDUCTIONS, in RECORDS and never in ROUTES -------------------------
  /*
   * The three message/receipt/reminder-context reads of the TENANT side render one invoice or one
   * payment into the text a tenant is sent. They read the same rows the detail reads above already
   * compare record for record, plus EmailTemplate, CompanySmsSettings, CompanyWhatsAppSettings and
   * CompanySettings - which are one row each for the whole company. So the second, third and
   * ninety-third rendering exercise the same query against the same four single-row tables.
   *
   * The reduction is therefore in RECORDS: the first six invoices and the first six payments by
   * _id, named here so the number is a decision rather than a default. Both ROUTES are compared,
   * which is what coverage means.
   *
   * AND IT IS THE ROUTE THAT WRITES. `getActiveEmailTemplate` calls `ensureDefaultEmailTemplates`
   * unconditionally (services/integration/email-template.service.ts:401 -> :344 -> :357
   * `prisma.emailTemplate.create`), so THE FIRST of these requests can CREATE EmailTemplate rows on
   * whichever side is missing a default. Six requests rather than ninety-three keeps that drift
   * small AND bounded, and the drift is asserted by row count rather than pinned by content - see
   * scripts/m2/declared-drift.json.
   */
  for (const inv of invoices.slice(0, 6)) {
    out.push({
      route: `${R}/invoices/:invoiceId/reminder-context`,
      name: `reminder context of invoice ${String(inv.invoiceNumber)}`,
      template: `${R}/invoices/{Invoice:${id(inv._id)}}/reminder-context`,
      reason:
        "The rendered reminder a tenant is actually sent, with the money in it as text. A DECLARED REDUCTION IN RECORDS: six of the 93 invoices, because the read adds only four single-row company tables to rows already compared one by one - AND because this read WRITES (email-template.service.ts:357), so every extra request is extra drift.",
    });
  }
  for (const p of payments.slice(0, 6)) {
    out.push({
      route: `${R}/payments/:paymentId/receipt-context`,
      name: `receipt context of payment ${String(p.receiptNumber ?? id(p._id))}`,
      template: `${R}/payments/{FinancialPayment:${id(p._id)}}/receipt-context`,
      reason:
        "The rendered receipt a tenant is actually sent. The same declared reduction, for the same two reasons: six of the 90 payments, and this read writes too.",
    });
  }

  /*
   * GET /invoices/:invoiceId/waafi-status/:referenceId, and WHY ONE REQUEST IS THE WHOLE ROUTE
   * HERE. The source holds NO WaafiPayTransaction document - the collection does not exist - so
   * there is no stored transaction to ask about and `{WaafiPayTransaction:...}` could not be
   * resolved on either side. The reference below is therefore a reference THE SYSTEM DOES NOT
   * HOLD, and what the two sides are compared on is THE REFUSAL, which is still an answer both
   * must agree on.
   *
   * That is also the only safe form of this request, and it is worth saying plainly: with a
   * PENDING transaction present, this GET SETTLES IT - `readWaafiPayTransactionStatus` reaches
   * `finalizeWaafiPayTransaction`, which creates a FinancialPayment, moves an Account balance,
   * writes AccountTransactions and posts a JournalEntry with its lines
   * (waafi-invoice-payment.service.ts:1154-1229). A GET that can create a payment cannot be put
   * twice to two databases and called a comparison. Under this fixture it cannot fire, and the
   * route is still compared rather than skipped.
   */
  if (invoices.length) {
    out.push({
      route: `${R}/invoices/:invoiceId/waafi-status/:referenceId`,
      name: "waafi status of a reference the system does not hold",
      template: `${R}/invoices/{Invoice:${id(invoices[0]._id)}}/waafi-status/m2-financial-admin-no-such-reference`,
      reason:
        "THE REFUSAL, compared. The source holds no WaafiPayTransaction at all, so this is the only form of the request that exists here - and the only safe one: with a pending transaction this GET would settle it and create a payment. Both sides must refuse the same way.",
    });
  }

  return out;
}

export const m2FinancialAdmin: Lane = {
  name: "m2-financial-admin",
  fixtureModels: FINANCIAL_FIXTURE_MODELS,
  mongoCollections: mongoCollectionsOf(FINANCIAL_FIXTURE_MODELS),
  rules: FINANCIAL_RULES,
  moneyPointers: FINANCIAL_MONEY,
  plan,
};
