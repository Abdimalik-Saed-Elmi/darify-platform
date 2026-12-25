import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * The suite runs with SUKAAN_DB unset, so without this file no test executes a PostgreSQL arm.
 * The provider is read once at module load (lib/db-provider.ts), so each arm loads the module
 * fresh under the environment it is about.
 */
type Filters = typeof import("./mongo-filters");
async function load(sukaanDb: string | undefined): Promise<Filters> {
  vi.resetModules();
  vi.stubEnv("SUKAAN_DB", sukaanDb === undefined ? "" : sukaanDb);
  return import("./mongo-filters");
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("mongo-filters on MongoDB: exactly what it returned before, model named or not", () => {
  for (const env of [undefined, "mongo", "MONGO", "anything-else"]) {
    it(`SUKAAN_DB=${String(env)}`, async () => {
      const f = await load(env);
      // TICKET 78: the null arm is on the MongoDB side too, and it is the ONLY arm that can match a
      // document the backfill normalised. Without it, 90 of 90 FinancialPayment rows dropped out of
      // four money paths on MongoDB while PostgreSQL kept them (cause F16).
      expect(f.notTrue("fromSecurityDeposit")).toEqual({ OR: [{ fromSecurityDeposit: false }, { fromSecurityDeposit: null }, { fromSecurityDeposit: { isSet: false } }] });
      expect(f.notTrue("fromSecurityDeposit", "FinancialPayment")).toEqual(f.notTrue("fromSecurityDeposit"));
      expect(f.nullOrUnset("invoiceId")).toEqual({ OR: [{ invoiceId: null }, { invoiceId: { isSet: false } }] });
      expect(f.nullOrUnset("invoiceId", "UtilityCharge")).toEqual(f.nullOrUnset("invoiceId"));
      expect(f.notCancelled()).toEqual({ OR: [{ cancelledAt: null }, { cancelledAt: { isSet: false } }] });
      expect(f.notCancelled("Expense")).toEqual(f.notCancelled());
      expect(f.notCancelled("InventoryUsage")).toEqual(f.notCancelled());
      expect(f.nullOrUnsetArms("bookRef", ["Account"])).toEqual([{ bookRef: null }, { bookRef: { isSet: false } }]);
      expect(f.nullOrUnset("neverMeasured")).toEqual({ OR: [{ neverMeasured: null }, { neverMeasured: { isSet: false } }] });
    });
  }
});

describe("mongo-filters on PostgreSQL: one measured arm per model.field, and no isSet anywhere", () => {
  const NULL_COLUMNS: Array<[string, string]> = [
    ["Expense", "cancelledAt"],
    ["UtilityCharge", "invoiceId"],
    ["InventoryItem", "stockOpenedAt"],
    ["SaleProduct", "stockOpenedAt"],
    ["Account", "bookRef"],
    ["LedgerAccount", "bookRef"],
    ["JournalEntry", "bookRef"],
    ["JournalLine", "bookRef"],
    ["User", "utilityCompanyId"],
    // M2 m2-global-platform (ticket 49): alarm-feed.service.ts platform alarms; measured CLEAN (isset-auditlog-company-id.json).
    ["AuditLog", "companyId"],
    // M2 m2-messaging-webhooks (ticket 50): hidden-traces.ts optionalFieldNotIn on the SMS / outbound logs.
    ["SmsMessage", "relatedEntityType"],
    ["OutboundMessage", "relatedType"],
    // sms-manager-scope.ts, "names no Building"; nullable, no default, left out at creation when not known. Not measured on MongoDB.
    ["SmsMessage", "buildingId"],
    ["SmsMessage", "batchId"],
    ["SmsBatch", "buildingId"],
    // M2 ticket 59: the inline isSet sites, each measured CLEAN (M2-inline-isset-1202/measure-clean/).
    ["ExpenseCategory", "ledgerAccountId"],
    ["SaleProduct", "baseUnitId"],
    ["InventoryItem", "baseUnitId"],
    ["PosSale", "status"],
    ["ReservationLink", "usedAt"],
    ["ReservationLink", "revokedAt"],
    ["Company", "currentPlanId"],
    // M2 ticket 79: UtilityPortalController.ts utilityBillPeriodWhere; measured CLEAN
    // (M2-ticket79-utility-dashboard-1205/measure/isset-utilitybill-billing-period-start.json).
    ["UtilityBill", "billingPeriodStart"],
    // P2-12 (#110): inventory-item.service.ts activeInventoryItem; measured CLEAN
    // (P2-12-business-doors/measure/run/isset-salesinventoryitem-effective-to.json).
    ["SalesInventoryItem", "effectiveTo"],
    // The invoicing runs; measured CLEAN (P3-invoice-runs/isset-lease-end-date-invoice-lease-id.json).
    ["Lease", "endDate"],
    ["Invoice", "leaseId"],
    // An invitation not yet accepted (user-invitation.service.ts); nullable, no default, never written at creation.
    ["UserInvitation", "acceptedAt"],
    // An Association's rows and a title link not ended yet; nullable, no default in both schemas. Not measured on MongoDB.
    ["AssocUnit", "effectiveTo"],
    ["ParticipationQuota", "effectiveTo"],
    ["AssocSharedPart", "effectiveTo"],
    ["AssocCommitteeMember", "effectiveTo"],
    ["TitleLink", "relinquishedOn"],
  ];
  for (const [model, field] of NULL_COLUMNS) {
    it(`nullOrUnset ${model}.${field} is { ${field}: null } alone`, async () => {
      const f = await load("postgres");
      expect(f.nullOrUnset(field, model)).toEqual({ OR: [{ [field]: null }] });
      expect(f.nullOrUnsetArms(field, model)).toEqual([{ [field]: null }]);
    });
  }
  it("notCancelled is Expense.cancelledAt", async () => {
    const f = await load("POSTGRES");
    expect(f.notCancelled("Expense")).toEqual({ OR: [{ cancelledAt: null }] });
  });
  /*
   * TICKET 78: notTrue now emits BOTH arms on PostgreSQL whatever the measured landing was. A
   * column that landed DEFAULT false matches the false arm and one that landed NULL matches the
   * null arm, so neither landing has to be guessed - and "not true" means false or null on both
   * engines, which is what the two sides have to agree on once the backfill has run. The
   * measurement is still REQUIRED to exist (the refusals below are unchanged): an unmeasured
   * column stays a STOP, not a silent guess.
   */
  it("a DEFAULT false column gets the null arm too, so the two engines mean one thing", async () => {
    const f = await load("postgres");
    expect(f.notTrue("fromSecurityDeposit", "FinancialPayment")).toEqual({ OR: [{ fromSecurityDeposit: false }, { fromSecurityDeposit: null }] });
    expect(f.notTrue("isUtilityOnly", "Invoice")).toEqual({ OR: [{ isUtilityOnly: false }, { isUtilityOnly: null }] });
  });
  it("fromHoldingDeposit, nullable with no default, gets the null arm", async () => {
    const f = await load("postgres");
    expect(f.notTrue("fromHoldingDeposit", "FinancialPayment")).toEqual({ OR: [{ fromHoldingDeposit: false }, { fromHoldingDeposit: null }] });
  });
  it("the arms for several models at once", async () => {
    const f = await load("postgres");
    expect(f.nullOrUnsetArms("stockOpenedAt", ["InventoryItem", "SaleProduct"])).toEqual([{ stockOpenedAt: null }]);
    expect(f.nullOrUnsetArms("bookRef", ["Account", "LedgerAccount", "JournalEntry", "JournalLine"])).toEqual([{ bookRef: null }]);
  });
});

describe("mongo-filters on PostgreSQL: what it refuses", () => {
  it("a call that names no model", async () => {
    const f = await load("postgres");
    expect(() => f.notCancelled()).toThrow(/names no model/);
    expect(() => f.nullOrUnset("invoiceId")).toThrow(/names no model/);
    expect(() => f.notTrue("isUtilityOnly")).toThrow(/names no model/);
    expect(() => f.nullOrUnsetArms("bookRef")).toThrow(/names no model/);
    expect(() => f.nullOrUnsetArms("bookRef", [])).toThrow(/names no model/);
  });
  it("a measured field NAME on a model that was not measured", async () => {
    const f = await load("postgres");
    for (const m of ["InventoryUsage", "AssocBudgetCancellation", "Invoice", "FinancialPayment"]) {
      expect(() => f.notCancelled(m)).toThrow(/no measured PostgreSQL translation/);
    }
    for (const m of ["FinancialPayment", "InvoiceReminder", "WaafiPayTransaction"]) {
      expect(() => f.nullOrUnset("invoiceId", m)).toThrow(/no measured PostgreSQL translation/);
    }
    expect(() => f.nullOrUnsetArms("bookRef", ["Account", "AssocReconciliation"])).toThrow(/AssocReconciliation\.bookRef/);
    expect(() => f.notTrue("isUtilityOnly", "FinancialPayment")).toThrow(/no measured PostgreSQL translation/);
  });
  it("an unknown field, and every name Object.prototype would lend", async () => {
    const f = await load("postgres");
    for (const name of ["neverMeasured", "constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"]) {
      expect(() => f.nullOrUnset(name, "Expense")).toThrow(/no measured PostgreSQL translation/);
      expect(() => f.notTrue(name, "FinancialPayment")).toThrow(/no measured PostgreSQL translation/);
      expect(() => f.nullOrUnsetArms(name, ["Account"])).toThrow(/no measured PostgreSQL translation/);
      expect(() => f.nullOrUnset("cancelledAt", name)).toThrow(/no measured PostgreSQL translation/);
    }
  });
  it("nullOrUnset on a column where absent is not NULL", async () => {
    const f = await load("postgres");
    expect(() => f.nullOrUnset("isUtilityOnly", "Invoice")).toThrow(/did not land as NULL/);
  });
});

describe("mongo-filters: the provider is the one the client was built from", () => {
  it("loaded for MongoDB, then SUKAAN_DB says postgres: throws, and does not emit { f: null } alone", async () => {
    const f = await load(undefined);
    vi.stubEnv("SUKAAN_DB", "postgres");
    expect(() => f.notCancelled("Expense")).toThrow(/Refusing to choose a filter arm/);
    expect(() => f.nullOrUnsetArms("bookRef", ["JournalLine"])).toThrow(/Refusing to choose a filter arm/);
  });
  it("loaded for PostgreSQL, then SUKAAN_DB unset: throws, and does not emit isSet", async () => {
    const f = await load("postgres");
    vi.stubEnv("SUKAAN_DB", "");
    expect(() => f.notTrue("isUtilityOnly", "Invoice")).toThrow(/Refusing to choose a filter arm/);
  });
  it("lib/prisma.ts takes the provider from lib/db-provider.ts and no longer reads SUKAAN_DB itself", () => {
    const src = path.resolve(__dirname, "..");
    const prismaTs = fs.readFileSync(path.join(src, "lib", "prisma.ts"), "utf8");
    expect(prismaTs).toMatch(/import \{ usePostgres \} from '\.\/db-provider'/);
    expect(prismaTs).not.toMatch(/process\.env\.SUKAAN_DB/);
    expect(fs.readFileSync(path.join(src, "utils", "mongo-filters.ts"), "utf8")).toMatch(/from "@\/lib\/db-provider"/);
  });
});

describe("mongo-filters: every call site in src is pinned to the model it names", () => {
  const SRC = path.resolve(__dirname, "..");
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return walk(p);
      return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [p] : [];
    });
  const CALL = /\b(notTrue|nullOrUnset|notCancelled|nullOrUnsetArms)\(([^()]*)\)/g;
  const found: string[] = [];
  for (const file of walk(SRC)) {
    const rel = path.relative(SRC, file).split(path.sep).join("/");
    if (rel === "utils/mongo-filters.ts") continue;
    for (const m of fs.readFileSync(file, "utf8").matchAll(CALL)) found.push(`${rel} ${m[1]}(${m[2]})`);
  }

  it("the set of calls is exactly this, and every one names its model", () => {
    // The MaintenanceCostController defect (its query now in business/pm/maintenance, #163) is FIXED by the owner's ruling of 1 December 2026:
    // the Expense query carries notCancelled("Expense"), and the inventoryUsage query carries no
    // filter at all - InventoryUsage has no cancelledAt column in either schema, and the old call
    // failed Prisma's validation on both providers, 500ing the route (money review, 1 Dec 2026).
    expect([...new Set(found)].sort()).toEqual(
      [
        'controller/admin/expense/ExpenseController.ts notCancelled("Expense")',
        'business/pm/utility-charges/infrastructure/utility-charge-handlers.ts nullOrUnset("invoiceId", "UtilityCharge")',
        'controller/admin/user/CompanyUsers.Controller.ts nullOrUnsetArms("utilityCompanyId", "User")',
        // M2 ticket 79: utilityBillPeriodWhere, the utility dashboard's period filter. Before it was
        // ported here, this site was an INLINE isSet and GET /api/v1/utility/dashboard answered 500 on
        // PostgreSQL for a real UTILITY_ADMIN with periodMode=month.
        'controller/utility/UtilityPortalController.ts nullOrUnsetArms("billingPeriodStart", "UtilityBill")',
        // M2 m2-global-platform (ticket 49): the platform alarm feed's three null-or-unset arms on AuditLog.companyId.
        'services/alarms/alarm-feed.service.ts nullOrUnsetArms("companyId", "AuditLog")',
        'services/books/books.service.ts nullOrUnsetArms("bookRef", ["Account", "LedgerAccount", "JournalEntry", "JournalLine"])',
        'services/financial/deposit-settlement.service.ts notTrue("fromSecurityDeposit", "FinancialPayment")',
        'services/financial/invoice.service.ts notTrue("isUtilityOnly", "Invoice")',
        // The discount a lease has given: read from its rent Invoices, the utility-only ones left out.
        'services/financial/lease-discount-history.ts notTrue("isUtilityOnly", "Invoice")',
        'services/financial/waafi-invoice-payment.service.ts nullOrUnsetArms("refundClaimedAt", "WaafiPayTransaction")',
        'services/rent-schedule.service.ts notTrue("isUtilityOnly", "Invoice")',
        'services/report/building-performance.service.ts notCancelled("Expense")',
        'services/report/collected-income.service.ts notTrue("fromHoldingDeposit", "FinancialPayment")',
        'services/report/collected-income.service.ts notTrue("fromSecurityDeposit", "FinancialPayment")',
        'services/report/dashboard-financials.service.ts notCancelled("Expense")',
        'services/report/expense-analysis.service.ts notCancelled("Expense")',
        'services/report/expenses-report.service.ts notCancelled("Expense")',
        'services/report/maintenance-costs.service.ts notCancelled("Expense")',
        'services/report/platform-report.service.ts notCancelled("Expense")',
        'services/report/platform-report.service.ts notTrue("fromHoldingDeposit", "FinancialPayment")',
        'services/report/platform-report.service.ts notTrue("fromSecurityDeposit", "FinancialPayment")',
        'services/stock/stock.service.ts nullOrUnsetArms("stockOpenedAt", ["InventoryItem", "SaleProduct"])',
        'services/utility/utility-charge.service.ts notTrue("isUtilityOnly", "Invoice")',
        'services/utility/utility-charge.service.ts nullOrUnset("invoiceId", "UtilityCharge")',
        // M2 m2-messaging-webhooks (ticket 50): a pass-through; its callers are pinned below.
        "platform/access/hidden-traces.ts nullOrUnsetArms(field, model)",
        // M2 ticket 59: the inline isSet sites the helpers could not see, ported.
        'services/books/books.service.ts nullOrUnsetArms("ledgerAccountId", "ExpenseCategory")',
        'services/stock/units-of-measure.service.ts nullOrUnsetArms("baseUnitId", "SaleProduct")',
        'services/stock/units-of-measure.service.ts nullOrUnsetArms("baseUnitId", "InventoryItem")',
        'services/shop/shop-account.service.ts nullOrUnsetArms("status", "PosSale")',
        'business/pm/reservation/reservation-link.service.ts nullOrUnsetArms("usedAt", "ReservationLink")',
        'business/pm/reservation/reservation-link.service.ts nullOrUnsetArms("revokedAt", "ReservationLink")',
        'prisma/seed.ts nullOrUnsetArms("currentPlanId", "Company")',
        // P2-12 (#110): activeInventoryItem. Before it was ported here this site was an INLINE isSet, and
        // POST /api/v1/admin/sales/buildings/:buildingId/attachment/end answered 500 on PostgreSQL.
        'business/sales/inventory-item.service.ts nullOrUnsetArms("effectiveTo", "SalesInventoryItem")',
        // P2-13 (#163): the costs read moved from controller/admin/maintenance/MaintenanceCostController.ts with
        // its PR #16 ruling - a cancelled Expense is not a cost. Same call, same count.
        'business/pm/maintenance/infrastructure/prisma-maintenance.ts notCancelled("Expense")',
        // The invoicing runs and the occupancy trend: a Lease with no end date, and an Invoice that names no Lease.
        "services/financial/auto-invoice.service.ts nullOrUnset('endDate', 'Lease')",
        'services/financial/bulk-invoice-generate.service.ts nullOrUnset("endDate", "Lease")',
        // An Invoice of the lease's tenant and Unit that names no Lease (the deposit reads it through invoicesOfLeaseOrParty).
        'services/financial/invoice.service.ts nullOrUnset("leaseId", "Invoice")',
        // The part-billed alarm reads the rent Invoices of a lease's period.
        "services/financial/auto-invoice.service.ts notTrue('isUtilityOnly', 'Invoice')",
        'services/report/occupancy.service.ts nullOrUnset("endDate", "Lease")',
        // An invitation not yet accepted: issued, closed by a new one, and accepted once.
        'platform/onboarding/user-invitation.service.ts nullOrUnset("acceptedAt", "UserInvitation")',
        // What a manager reads under SMS: a message, or a batch, that names no Building.
        'services/sms/sms-manager-scope.ts nullOrUnsetArms("batchId", "SmsMessage")',
        'services/sms/sms-manager-scope.ts nullOrUnsetArms("buildingId", "SmsBatch")',
        'services/sms/sms-manager-scope.ts nullOrUnsetArms("buildingId", "SmsMessage")',
        // The last four inline isSet sites: an Association's rows not ended yet, and the seller's title link at the close of a sale.
        'business/assoc/association.service.ts nullOrUnsetArms("effectiveTo", ["AssocUnit", "ParticipationQuota"])',
        'business/assoc/building-attachment.service.ts nullOrUnsetArms("effectiveTo", ["AssocUnit", "AssocSharedPart", "AssocCommitteeMember"])',
        'business/assoc/levy-run.service.ts nullOrUnsetArms(to, ["AssocUnit", "ParticipationQuota"])',
        'business/sales/title/title-chain.service.ts nullOrUnsetArms("relinquishedOn", "TitleLink")',
      ].sort(),
    );
    // 29 before the 2 Dec lanes; +3 alarm-feed (ticket 49) +1 hidden-traces pass-through (ticket 50)
    // +7 inline isSet sites (ticket 59); +1 utilityBillPeriodWhere (ticket 79, the utility dashboard);
    // +1 activeInventoryItem (P2-12, #110).
    // -1: the waiting Utility Charges are one filter (waitingCharge), read in the transaction that bills them.
    // +1 the claim of a WaafiPay refund (migration 0008).
    // +4: an open-ended Lease in both invoicing runs and the occupancy trend, and an Invoice that names no Lease.
    // +1: the discount a lease has given (lease-discount-history).
    // +1: that history also reads the lease's primary tenant and Unit's Invoices that name no Lease.
    // +1: an invitation not yet accepted.
    // -1: the discount history reads a lease's Invoices through invoicesOfLeaseOrParty (invoice.service.ts).
    // +1: a deposit billed by an Invoice that names no Lease.
    // -1: the deposit reads it through invoicesOfLeaseOrParty; +1: the part-billed alarm's rent Invoices.
    // +4: a message, or a batch, that names no Building (sms-manager-scope; the batch's is asked in both rules).
    // +4: the last four inline isSet sites (the Associations' three services and the title chain).
    expect(found.length).toBe(57);
  });

  it("the MongoDB arm of every ticket-59 site is byte-identical to the inline literal it replaced", async () => {
    const f = await load(undefined);
    // The exact text each site held at a786a51a, as JSON.
    const before: Array<[string, string, unknown]> = [
      ["ledgerAccountId", "ExpenseCategory", [{ ledgerAccountId: null }, { ledgerAccountId: { isSet: false } }]],
      ["baseUnitId", "SaleProduct", [{ baseUnitId: null }, { baseUnitId: { isSet: false } }]],
      ["baseUnitId", "InventoryItem", [{ baseUnitId: null }, { baseUnitId: { isSet: false } }]],
      ["usedAt", "ReservationLink", [{ usedAt: null }, { usedAt: { isSet: false } }]],
      ["revokedAt", "ReservationLink", [{ revokedAt: null }, { revokedAt: { isSet: false } }]],
      ["currentPlanId", "Company", [{ currentPlanId: null }, { currentPlanId: { isSet: false } }]],
      // P2-12 (#110): activeInventoryItem's literal at 85b28fa3.
      ["effectiveTo", "SalesInventoryItem", [{ effectiveTo: null }, { effectiveTo: { isSet: false } }]],
      // The Associations' open rows, and the title link a sale ends.
      ["effectiveTo", "AssocUnit", [{ effectiveTo: null }, { effectiveTo: { isSet: false } }]],
      ["effectiveTo", "ParticipationQuota", [{ effectiveTo: null }, { effectiveTo: { isSet: false } }]],
      ["effectiveTo", "AssocSharedPart", [{ effectiveTo: null }, { effectiveTo: { isSet: false } }]],
      ["effectiveTo", "AssocCommitteeMember", [{ effectiveTo: null }, { effectiveTo: { isSet: false } }]],
      ["relinquishedOn", "TitleLink", [{ relinquishedOn: null }, { relinquishedOn: { isSet: false } }]],
    ];
    for (const [field, model, literal] of before) {
      expect(JSON.stringify(f.nullOrUnsetArms(field, model))).toBe(JSON.stringify(literal));
    }
  });

  /*
   * THE 30-SECOND BUDGET ON THE NEXT TWO TESTS, and why it is a budget rather than a workaround.
   *
   * Both do a COLD dynamic `import("@/services/shop/shop-account.service")` after
   * `vi.resetModules()`, which transpiles a large module graph. There is no `testTimeout` anywhere
   * in this repository, so these were running on vitest's DEFAULT 5000 ms - a number nobody chose.
   * Measured 5 December 2026: the first of them takes ~967 ms alone and the second ~913 ms once the
   * graph is warm, so the headroom is five-fold; but beside a sibling file that spawns an
   * 18.8-second sweep (utils/inline-isset-sweep.test.ts, and now isset-null-arm-sweep.test.ts),
   * CPU contention ate it and the first test TIMED OUT four attempts out of four. On an idle box it
   * passes 44 of 44, twice - the signature of a load-dependent flake, not a broken test.
   *
   * The assertion itself is a BYTE COMPARISON of an exported constant and has no timing semantics
   * at all, so a 5-second ceiling is not measuring anything worth measuring. 30 seconds is.
   */
  it("NOT_VOIDED_SALE itself (the exported constant) is byte-identical on MongoDB to its a786a51a literal", async () => {
    // Loaded under the MongoDB provider. The literal listed { isSet: false } first; the port's
    // .reverse() of the helper's arms is what keeps that order.
    await load(undefined);
    const { NOT_VOIDED_SALE } = await import("@/services/shop/shop-account.service");
    expect(JSON.stringify(NOT_VOIDED_SALE)).toBe(
      JSON.stringify({ OR: [{ status: { isSet: false } }, { status: null }, { status: "COMPLETED" }] }),
    );
  }, 30_000);

  it("NOT_VOIDED_SALE itself on PostgreSQL: NULL or COMPLETED, and no isSet", async () => {
    await load("postgres");
    const { NOT_VOIDED_SALE } = await import("@/services/shop/shop-account.service");
    expect(NOT_VOIDED_SALE).toEqual({ OR: [{ status: null }, { status: "COMPLETED" }] });
  }, 30_000);

  it("the sources hold the ported shapes (a reverted site, or a lost .reverse(), fails here)", () => {
    const read = (p: string) => fs.readFileSync(path.join(SRC, p), "utf8");
    expect(read("services/shop/shop-account.service.ts")).toContain(
      'OR: [...nullOrUnsetArms("status", "PosSale").reverse(), { status: PosSaleStatus.COMPLETED }],',
    );
    for (const p of [
      "services/books/books.service.ts",
      "services/stock/units-of-measure.service.ts",
      "services/shop/shop-account.service.ts",
      "business/pm/reservation/reservation-link.service.ts",
      "prisma/seed.ts",
    ]) {
      expect(read(p).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "")).not.toMatch(/isSet\s*:/);
    }
  });

  it("every optionalFieldNotIn call names its model (hidden-traces.ts passes it to nullOrUnsetArms)", () => {
    const OFN = /\boptionalFieldNotIn<[^>]*>\(\s*"([^"]+)"\s*,\s*[^,()]+,\s*"([^"]+)"\s*\)/g;
    const sites: string[] = [];
    let any = 0;
    for (const file of walk(SRC)) {
      const rel = path.relative(SRC, file).split(path.sep).join("/");
      const text = fs.readFileSync(file, "utf8");
      // every CALL (a call is typed with its Prisma where-input; the definition is `<W>`)
      any += (text.match(/\boptionalFieldNotIn<Prisma\./g) || []).length;
      for (const m of text.matchAll(OFN)) sites.push(`${rel} ${m[2]}.${m[1]}`);
    }
    expect(sites.sort()).toEqual(
      [
        "controller/admin/message/OutboundMessageController.ts OutboundMessage.relatedType",
        "controller/admin/message/OutboundMessageController.ts OutboundMessage.relatedType",
        "services/sms/sms-visible-messages.ts SmsMessage.relatedEntityType",
      ].sort(),
    );
    expect(any).toBe(sites.length);
  });
});
