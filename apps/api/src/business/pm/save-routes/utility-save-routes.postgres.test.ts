/**
 * THE SAVE ROUTES AND THE READS OF UTILITIES, ON A REAL POSTGRESQL: the meter readings billed on Invoices, the Service
 * Providers and their logins, the Bulk Bills of in-house providers, and the bills and the settings of the service provider
 * portal.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. A case is written once and runs on every
 * mount that serves it. After the cases, `also` proves what takes more than one request: the same request twice, and a
 * reading that lands on the unpaid rent Invoice of its month.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { expect, vi } from "vitest";
import { hexId } from "@/test-support/pg-race";
import { realNow, type ReadAsk, type ReadRouteCase } from "@/test-support/pg-read-routes";
import { booked, changesOf, day, proveSaveRoutes, said, type Actor, type Answer, type Changes, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";

/**
 * The outside providers' stand-ins, which the app of these tests is started with (pg-save-routes.ts): SMS and e-mail are
 * answered in this process. The WhatsApp session is theirs too, whole: no browser, no session folder, nothing linked.
 */
const fakes = createRequire(__filename)(path.resolve(__dirname, "../../../../scripts/p2/fake-providers/fake-providers.cjs")) as {
  FAKE: Record<"resendKey" | "resendKeyRefused" | "smsPassword" | "smsPasswordRefused" | "dlrSecret" | "whatsappVerifyToken", string>;
  maskSecrets(v: unknown): unknown;
  control: { nextStart: string };
  whatsappService: Record<string, unknown>;
};
const { FAKE } = fakes;
vi.mock("@/services/integration/whatsapp-web.service", () => fakes.whatsappService);

const C = hexId(0xc0c); // Hamar Homes
const D = hexId(0xd0c); // another Company
const S = hexId(0xe0c); // a Company whose Property Management is suspended
const person = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa200 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = person(1, "Ahmed", "ADMIN", C);
const MANAGER = person(2, "Hassan", "MANAGER", C); // of HODAN
const OTHER_MANAGER = person(3, "Yusuf", "MANAGER", C); // of BAKARA
const D_ADMIN = person(4, "Farah", "ADMIN", D);
const D_MANAGER = person(5, "Liban", "MANAGER", D);
const TENANT_USER = person(6, "Amina", "TENANT", C);
const UTIL = person(7, "Warsame", "UTILITY_ADMIN", C); // the water company's login
const UTIL_OTHER = person(8, "Ubah", "UTILITY_ADMIN", C); // the power company's login
const UTIL_BOTH = person(9, "Bashir", "UTILITY_ADMIN", C); // both
const UTIL_OLD = person(10, "Ilyas", "UTILITY_ADMIN", C); // the waste company's only login
const UTIL_D = person(11, "Sagal", "UTILITY_ADMIN", D);
const S_ADMIN = person(12, "Jama", "ADMIN", S);
const S_MANAGER = person(13, "Idil", "MANAGER", S);

const HODAN = hexId(0xb21);
const BAKARA = hexId(0xb22);
const D_BUILDING = hexId(0xb23);
const S_BUILDING = hexId(0xb24);
const KEYS = ["h1", "h2", "b1", "foreign"] as const;
type Key = (typeof KEYS)[number];
const ids = (from: number) => Object.fromEntries(KEYS.map((k, i) => [k, hexId(from + i)])) as Record<Key, string>;
const UNIT = ids(0x1201);
const TENANT = ids(0x2201);
const LEASE = ids(0x4201);
/** Each Tenant's e-mail: what a statement read must not show for a Unit outside the provider's Buildings. */
const TENANT_EMAIL = Object.fromEntries(KEYS.map((k) => [k, `tenant.${k}@example.test`])) as Record<Key, string>;
const companyOf = (k: Key) => (k === "foreign" ? D : C);
const buildingOf = (k: Key) => ({ h1: HODAN, h2: HODAN, b1: BAKARA, foreign: D_BUILDING })[k];
const BUILDING_OWNER = hexId(0x3201);
const D_BUILDING_OWNER = hexId(0x3202);

/** In-house providers bill on Invoices; the others bill through their own portal. */
const PROVIDER = {
  water: hexId(0x8511), power: hexId(0x8512), waste: hexId(0x8513), // in-house, C
  waterCo: hexId(0x8514), // Hodan Water, serves HODAN only
  powerCo: hexId(0x8515), // Banadir Power, serves every Building
  oldCo: hexId(0x8516), // Old Waste, to be removed
  gone: hexId(0x8517), // removed already
  foreign: hexId(0x8518), // D's in-house power
  foreignCo: hexId(0x8519), // D's water company
};
const SUPPLIER = { own: hexId(0x8611), foreign: hexId(0x8612) };
const CASH = { bank: hexId(0x8011) };
/** h1: a reading of 1000 (nothing billed) in October, 9 of water on its unpaid December Invoice. h2: 12.50 of water and 5.25 of waste waiting since October. */
const CHARGE = { h1Reading: hexId(0x5201), h1Billed: hexId(0x5202), h2Water: hexId(0x5203), h2Waste: hexId(0x5204), b1: hexId(0x5205), foreign: hexId(0x5206) };
const INVOICE = { h1Dec: hexId(0x7201), foreign: hexId(0x7202) };
/** Bills of the water company for h1. `stray`: one it sent for b1, in BAKARA, which it does not serve. */
const BILL = { draft: hexId(0x5301), sent: hexId(0x5302), paid: hexId(0x5303), cancelled: hexId(0x5304), foreign: hexId(0x5305), stray: hexId(0x5306) };
const CUSTOMER = { h1: hexId(0x5401), foreign: hexId(0x5402), b1: hexId(0x5403) };
const made = { bulkNov: "", bulkOct: "", bulkCancelled: "", foreignBulk: "" };
const madeId = (param: string, of: keyof typeof made) => ({ get [param]() { return made[of]; } }) as Record<string, string>;

async function seed(app: SaveRouteApp) {
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
  vi.stubEnv("API_PUBLIC_URL", "https://api.example.test"); // of the delivery-report address; put back with the app's own
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Banadir Homes"], [S, "Jazeera Homes"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day("2026-01-01"), utility_supplier_version: 1, ...at });
    await add("platform_entitlements", { id, company_id: id, capability: "pm", source: "plan", status: id === S ? "suspended" : "active", starts_on: day("2026-01-01"), ...at });
    for (const kind of ["INVOICE", "RECEIPT"]) await add("document_number_counter", { id: `${kind}-${id}`, company_id: id, kind, period: kind === "INVOICE" ? "26" : "2026", last_number: 0, ...at });
  }
  for (const u of [ADMIN, MANAGER, OTHER_MANAGER, D_ADMIN, D_MANAGER, TENANT_USER, S_ADMIN, S_MANAGER]) {
    await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, ...at });
  }
  for (const [id, company_id, name] of [[BUILDING_OWNER, C, "Hodan Yusuf"], [D_BUILDING_OWNER, D, "Ilhan Warsame"]]) await add("core_persons", { id, company_id, kind: "INDIVIDUAL", origin: "RECORDED", name, ...at });
  for (const [id, company_id, name, manager] of [[HODAN, C, "Hodan Towers", MANAGER], [BAKARA, C, "Bakara Plaza", OTHER_MANAGER], [D_BUILDING, D, "Lido House", D_MANAGER], [S_BUILDING, S, "Jazeera House", S_MANAGER]] as const) {
    await add("building", { id, company_id, name, ...at });
    await add("staff_assignment", { id, company_id, user_id: manager.id, building_id: id, role: "MANAGER", is_active: true, ...at });
  }
  for (const key of KEYS) {
    const [company_id, id] = [companyOf(key), UNIT[key]];
    await add("unit", { id, company_id, building_id: buildingOf(key), unit_number: key.toUpperCase(), floor_number: 1, status: "OCCUPIED", ...at });
    await add("pm_rental_profiles", { id, unit_id: id, company_id, status: "OCCUPIED", ...at });
    await add("pm_unit_letting_guards", { id, company_id });
    await add("core_persons", { id: TENANT[key], company_id, kind: "INDIVIDUAL", origin: "RECORDED", name: `Tenant of ${key}`, phone: "+252615550101", ...at });
    await add("tenant", { id: TENANT[key], company_id, person_id: TENANT[key], display_name: `Tenant of ${key}`, contact_phone: "+252615550101", contact_email: TENANT_EMAIL[key], is_active: true, ...at });
    await add("lease", { id: LEASE[key], company_id, unit_id: id, status: "ACTIVE", start_date: day("2026-01-01"), end_date: day("2027-10-31"), rent_amount: 300, billing_period_months: 1, currency: "USD", ...at });
    await add("lease_tenant", { id: LEASE[key], company_id, lease_id: LEASE[key], tenant_id: TENANT[key], role: "PRIMARY", ...at });
  }
  await add("supplier", { id: SUPPLIER.own, company_id: C, name: "Juba Power Supply", ...at });
  await add("supplier", { id: SUPPLIER.foreign, company_id: D, name: "Lido Power Supply", ...at });
  for (const [id, company_id, name, type, own, rate, fixed, extra] of [
    [PROVIDER.water, C, "Own water", "WATER", true, 1.5, null, { unit_label: "m³" }],
    [PROVIDER.power, C, "Own power", "ELECTRICITY", true, 0.4, null, { buying_rate: 0.25, supplier_id: SUPPLIER.own }],
    [PROVIDER.waste, C, "Own waste", "WASTE", true, null, 5.25, { unit_label: "fee" }],
    [PROVIDER.waterCo, C, "Hodan Water", "WATER", false, 2, null, { unit_label: "m³", payment_instructions: "EVC 5550123" }],
    [PROVIDER.powerCo, C, "Banadir Power", "ELECTRICITY", false, 0.5, null, {}],
    [PROVIDER.oldCo, C, "Old Waste", "WASTE", false, null, 3, { unit_label: "fee" }],
    [PROVIDER.gone, C, "Gone Water", "WATER", false, 1, null, { is_deleted: true, is_active: false }],
    [PROVIDER.foreign, D, "Lido power", "ELECTRICITY", true, 0.4, null, { buying_rate: 0.3, supplier_id: SUPPLIER.foreign }],
    [PROVIDER.foreignCo, D, "Lido Water", "WATER", false, 2, null, { unit_label: "m³" }],
  ] as const) {
    await add("utility_company", { id, company_id, name, type, is_own_company_utility: own, rate_per_unit: rate, fixed_amount: fixed, ...extra, ...at });
  }
  await add("utility_company_building", { utility_company_id: PROVIDER.waterCo, building_id: HODAN });
  for (const [u, primary, all] of [[UTIL, PROVIDER.waterCo, [PROVIDER.waterCo]], [UTIL_OTHER, PROVIDER.powerCo, [PROVIDER.powerCo]], [UTIL_BOTH, PROVIDER.waterCo, [PROVIDER.waterCo, PROVIDER.powerCo]], [UTIL_OLD, PROVIDER.oldCo, [PROVIDER.oldCo]], [UTIL_D, PROVIDER.foreignCo, [PROVIDER.foreignCo]]] as const) {
    await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, utility_company_id: primary, ...at });
    for (const p of all) await add("user_utility_company", { user_id: u.id, utility_company_id: p });
  }
  for (const [id, company_id, p] of [[hexId(0x5501), C, PROVIDER.waterCo], [hexId(0x5502), D, PROVIDER.foreignCo]]) {
    await add("utility_company_sms_settings", { id, company_id, utility_company_id: p, username: "water", api_password_encrypted: encryptSmsSecret("stand-in"), sender_id: "WATER", ...at });
  }
  // The waste company has its e-mail set up and its WhatsApp phone linked; the water and the power company have neither.
  await add("utility_company_integration_settings", { id: hexId(0x5503), company_id: C, utility_company_id: PROVIDER.oldCo, email_address: "waste@example.test", from_name: "Old Waste", resend_api_key_encrypted: encryptSmsSecret(FAKE.resendKey), ...at });
  await add("utility_company_whats_app_settings", { id: hexId(0x5504), company_id: C, utility_company_id: PROVIDER.oldCo, connection_mode: "web", enabled: true, web_status: "ready", linked_phone: "252615550188", linked_push_name: "Old Waste", web_client_id: `utility_${PROVIDER.oldCo}`, webhook_verify_token: FAKE.whatsappVerifyToken, last_connected_at: day("2026-12-01"), ...at });
  await add("account", { id: CASH.bank, company_id: C, name: "Main bank", type: "BANK", balance: 0, ...at });

  // HODAN, BAKARA and D's Building are in Property Management from the start of the year.
  const prisma = (await import("@/lib/prisma")).default;
  const { ensureChartOfAccounts } = await import("@/services/books/books.service");
  for (const company of [C, D]) await ensureChartOfAccounts(prisma, company);
  const { attachPmBuilding } = await import("@/business/pm/building-attachment.service");
  const actor = (a: Actor) => ({ userId: a.id, role: a.role, companyId: a.companyId!, name: a.name });
  for (const [buildingId, unitIds, by, owner] of [[HODAN, [UNIT.h1, UNIT.h2], ADMIN, BUILDING_OWNER], [BAKARA, [UNIT.b1], ADMIN, BUILDING_OWNER], [D_BUILDING, [UNIT.foreign], D_ADMIN, D_BUILDING_OWNER]] as const) {
    await prisma.$transaction((tx) => attachPmBuilding(tx, { companyId: by.companyId!, buildingId, effectiveFrom: day("2026-01-01"), unitIds: [...unitIds], byUserId: by.id, owner: { ownerPersonId: owner, actor: actor(by) } }), { timeout: 30_000 });
  }

  // h1's December rent, unpaid, carries 9 of water; D's carries nothing.
  for (const [id, key, water] of [[INVOICE.h1Dec, "h1", 9], [INVOICE.foreign, "foreign", 0]] as const) {
    await add("invoice", {
      id, company_id: companyOf(key), invoice_number: `T-${id.slice(-4)}`, lease_id: LEASE[key], unit_id: UNIT[key], tenant_id: TENANT[key], building_id: buildingOf(key), rent_amount: 300, water_amount: water || null,
      total_amount: 300 + water, balance: 300 + water, status: "PENDING", invoice_date: day("2026-12-01"), due_date: day("2026-12-20"), period_start_date: day("2026-12-01"), period_end_date: day("2026-12-31"), ...at,
    });
  }
  // The list of charges is sorted by the period's end, then by the time a charge was made, newest first. Each charge is made
  // at its own second, so that the charges of one month have one order and a page of them holds the same rows on every run.
  const seededAt = realNow();
  const charge = (id: string, key: Key, type: string, month: string, amount: number, secondsAgo: number, extra: object = {}) =>
    add("utility_charge", { id, company_id: companyOf(key), unit_id: UNIT[key], lease_id: LEASE[key], tenant_id: TENANT[key], type, period_start: day(`2026-${month}-01`), period_end: day(`2026-${month}-28`), amount, created_at: new Date(seededAt - secondsAgo * 1000), ...extra, ...at });
  await charge(CHARGE.h1Reading, "h1", "ELECTRICITY", "10", 0, 1, { utility_company_id: PROVIDER.power, previous_reading: 1000, current_reading: 1000, units_used: 0, rate_per_unit: 0.4, reading_date: day("2026-10-28") });
  await charge(CHARGE.h1Billed, "h1", "WATER", "11", 9, 4, { utility_company_id: PROVIDER.water, previous_reading: 0, current_reading: 6, units_used: 6, rate_per_unit: 1.5, invoice_id: INVOICE.h1Dec });
  await charge(CHARGE.h2Water, "h2", "WATER", "10", 12.5, 2, { utility_company_id: PROVIDER.water, previous_reading: 0, current_reading: 8.33, units_used: 8.33, rate_per_unit: 1.5 });
  await charge(CHARGE.h2Waste, "h2", "WASTE", "10", 5.25, 3, { utility_company_id: PROVIDER.waste });
  await charge(CHARGE.b1, "b1", "WASTE", "10", 5.25, 0, { utility_company_id: PROVIDER.waste });
  await charge(CHARGE.foreign, "foreign", "WASTE", "10", 4, 5, {});

  // The water company's bills for h1: a draft for December, one sent for November, one paid and one cancelled.
  await add("utility_customer", { id: CUSTOMER.h1, company_id: C, utility_company_id: PROVIDER.waterCo, unit_id: UNIT.h1, building_id: HODAN, tenant_id: TENANT.h1, house_no: "H1", customer_name: "Tenant of h1", area: "Hodan Towers", ...at });
  await add("utility_customer", { id: CUSTOMER.foreign, company_id: D, utility_company_id: PROVIDER.foreignCo, unit_id: UNIT.foreign, building_id: D_BUILDING, tenant_id: TENANT.foreign, house_no: "FOREIGN", customer_name: "Tenant of foreign", area: "Lido House", ...at });
  await add("utility_customer", { id: CUSTOMER.b1, company_id: C, utility_company_id: PROVIDER.waterCo, unit_id: UNIT.b1, building_id: BAKARA, tenant_id: TENANT.b1, house_no: "B1", customer_name: "Tenant of b1", area: "Bakara Plaza", ...at });
  for (const [id, n, customer, provider, company_id, unit, tenant, status, month, prev, extra] of [
    [BILL.paid, "0001", CUSTOMER.h1, PROVIDER.waterCo, C, UNIT.h1, TENANT.h1, "PAID", "09", 40, { paid_at: day("2026-10-02"), paid_amount: 60, paid_method: "CASH" }],
    [BILL.cancelled, "0002", CUSTOMER.h1, PROVIDER.waterCo, C, UNIT.h1, TENANT.h1, "CANCELLED", "10", 500, { is_voided: true }],
    [BILL.sent, "0003", CUSTOMER.h1, PROVIDER.waterCo, C, UNIT.h1, TENANT.h1, "SENT", "11", 70, { sent_at: day("2026-11-02") }],
    [BILL.draft, "0004", CUSTOMER.h1, PROVIDER.waterCo, C, UNIT.h1, TENANT.h1, "DRAFT", "12", 100, {}],
    [BILL.foreign, "0005", CUSTOMER.foreign, PROVIDER.foreignCo, D, UNIT.foreign, TENANT.foreign, "DRAFT", "12", 10, {}],
    [BILL.stray, "0006", CUSTOMER.b1, PROVIDER.waterCo, C, UNIT.b1, TENANT.b1, "SENT", "11", 5, { sent_at: day("2026-11-02") }],
  ] as const) {
    await add("utility_bill", {
      id, bill_number: `Bill-26-${n}`, utility_company_id: provider, utility_customer_id: customer, company_id, unit_id: unit, tenant_id: tenant, status,
      issue_date: day(`2026-${month}-01`), due_date: day(`2026-${month}-15`), billing_period_start: day(`2026-${month}-01`), billing_period_end: day(`2026-${month}-28`),
      previous_reading: prev, current_reading: prev + 30, units_used: 30, rate_per_unit: 2, unit_label: "m³", usage_cost: 60, previous_balance: 0, total_amount: 60, ...extra, ...at,
    });
  }

  const { syncInvoiceBooks } = await import("@/services/financial/rent-postings.service");
  const { withCashAndBankTransaction } = await import("@/services/financial/cash-and-bank-posting.service");
  await prisma.$transaction(async (tx) => {
    await syncInvoiceBooks(tx, { companyId: C, invoiceId: INVOICE.h1Dec });
    await syncInvoiceBooks(tx, { companyId: D, invoiceId: INVOICE.foreign });
  });
  // The bank holds 1000 the partners put in.
  const { createManualJournal } = await import("@/services/books/accounting.service");
  const bank = await prisma.ledgerAccount.findFirstOrThrow({ where: { cashAndBankAccountId: CASH.bank } });
  const capital = await prisma.ledgerAccount.findFirstOrThrow({ where: { companyId: C, systemKey: "CAPITAL" } });
  await withCashAndBankTransaction((tx) => createManualJournal(tx, C, { date: "2026-01-02", memo: "Put in by the partners", lines: [{ ledgerAccountId: bank.id, debit: 1000 }, { ledgerAccountId: capital.id, credit: 1000 }] }, ADMIN.id));

  // What the power supplier billed for HODAN: November owed, October with 50 paid, September cancelled. D's November.
  const bulk = await import("@/services/utility/bulk-utility-bill.service");
  await withCashAndBankTransaction(async (tx) => {
    const bill = async (companyId: string, utilityCompanyId: string, buildingId: string, month: string, totalAmount: number) =>
      (await bulk.createBulkUtilityBillTx(tx, { companyId, utilityCompanyId, buildingId, bill: { periodStart: day(`2026-${month}-01`), periodEnd: day(`2026-${month}-28`), usage: totalAmount * 4, totalAmount, billDate: day(`2026-${month}-28`) } })).id;
    made.bulkNov = await bill(C, PROVIDER.power, HODAN, "11", 210.6);
    made.bulkOct = await bill(C, PROVIDER.power, HODAN, "10", 190);
    made.bulkCancelled = await bill(C, PROVIDER.power, HODAN, "09", 150);
    made.foreignBulk = await bill(D, PROVIDER.foreign, D_BUILDING, "11", 99);
    await bulk.recordBulkUtilityBillPaymentTx(tx, { companyId: C, billId: made.bulkOct, amount: 50, accountId: CASH.bank, paidAt: day("2026-11-05") });
    await bulk.cancelBulkUtilityBillTx(tx, { companyId: C, billId: made.bulkCancelled, reason: "Entered twice" });
  });
}

// ------------------------------------------------------------------ the requests

const FOREIGN_ADMIN = "another Company's admin";
const FOREIGN_MANAGER = "another Company's manager";
const OTHER_BUILDING = "a manager of another Building";
const NO_PM_ADMIN = "the admin of a Company whose Property Management is suspended";
const NO_PM_MANAGER = "the manager of a Company whose Property Management is suspended";
/** The module gate's own answer (403 MODULE_DISABLED), before any handler. */
const MODULE_DISABLED = { status: 403, error: "This needs the Property Management module." };
const FOREIGN_UTILITY = "another Company's service provider";
const OTHER_PROVIDER = "another service provider of the Company";
const foreignSays = (status: number, error: string | RegExp) => ({ [FOREIGN_ADMIN]: [status, error], [FOREIGN_MANAGER]: [status, error] }) as Record<string, [number, string | RegExp]>;
/** The request names no record: each Company's staff make one of their own with it. */
const OWN_RECORD = { [FOREIGN_ADMIN]: null, [FOREIGN_MANAGER]: null, [FOREIGN_UTILITY]: null, [OTHER_PROVIDER]: null };
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
/** The debits of the entries `booked` lists, in cents: what the books say was billed. */
const debited = (entries: Record<string, string[]>) => Object.values(entries).flat().map((l) => cents(l.split(" ").pop())).filter((n) => n > 0).reduce((a, b) => a + b, 0);
const REASON = { reason: "Entered for the wrong month" };

/** 150.25 kWh used since the reading of 1000, at 0.40: 60.10, on an Invoice of its own (November has no rent Invoice). */
const READING = { unitId: UNIT.h1, type: "ELECTRICITY", periodStart: "2026-11-01", periodEnd: "2026-11-30", currentReading: 1150.25, readingDate: "2026-11-30" };
const BULK_READINGS = { periodStart: "2026-11-01", periodEnd: "2026-11-30", charges: [{ unitId: UNIT.h1, type: "WASTE" }, { unitId: UNIT.h1, type: "ELECTRICITY", currentReading: 1100 }] };
const NEW_PROVIDER = { name: "Shabelle Power", type: "ELECTRICITY", email: "power@example.test", phone: "+252615550120", ratePerUnit: 0.6, assignedBuildingIds: [HODAN, D_BUILDING], initialUser: { name: "Hodan Ali", email: "Hodan.Ali@Example.Test", password: "a-long-password" } };
const NEW_LOGIN = { name: "Mahad Ali", email: "mahad@example.test", password: "a-long-password", phone: "+252615550121" };
const NEW_BULK = { utilityCompanyId: PROVIDER.power, buildingId: HODAN, periodStart: "2026-12-01", periodEnd: "2026-12-31", usage: 800, reference: "INV-2026-12" };
const NEW_BILL = { unitId: UNIT.h1, currentReading: 150, dueDate: "2026-12-25", billingPeriodStart: "2026-12-01", billingPeriodEnd: "2026-12-31" };
const SMS = { channels: ["sms"] };
const EMAIL_SAYS = "email: Resend email is not configured — set up in Settings → Integrations";
/** 120 bytes that are not a PDF, in base64 (the schema asks for at least 100 characters). */
const NOT_A_PDF = { pdf: { base64: Buffer.from("x".repeat(120)).toString("base64"), filename: "bill.pdf" } };
const NOT_A_PDF_SAYS = "PDF attachment is not a valid PDF file. Nothing was sent.";
const OUTSIDE_PM_SAYS = "Unit H1 is not in Property Management for the days of this service charge, so it cannot be billed on it. Add the unit to Property Management on its building's page for those days first. Nothing was changed.";
const NO_UNPAID_BILLS_SAYS = "Your service provider has no unpaid bills for this unit, so there is no statement to send. Nothing was sent.";

/** One message, by SMS, to the Tenant of h1: its row and the stand-in's record agree. */
const oneSms = (changes: Changes, app: SaveRouteApp, says: RegExp) => {
  expect(app.sent).toHaveLength(1);
  expect(app.sent[0]).toMatchObject({ provider: "hormuud", to: "615550101" });
  expect(app.sent[0].message).toMatch(says);
  expect(changes.sms_message.added[0]).toMatchObject({ company_id: C, to_phone: expect.stringMatching(/615550101$/), status: "SENT", body: app.sent[0].message });
};

// ------------------------------------------------------------------ the portal's settings

/** A request for one of the sender's providers; without it the request is for his active one. */
const forProvider = (id: string) => () => ({ "x-utility-company-id": id });
const NOT_ASSIGNED_SAYS = "You are not assigned to that service provider";
const NO_REVERT_SAYS = "This service manages its own integrations and cannot revert to property company defaults";
const NOT_LINKED_SAYS = "Link WhatsApp Web with the QR code before enabling messaging.";
const NOT_CONNECTED_SAYS = "WhatsApp Web is not connected. Link your device first.";
const NO_EMAIL_SAYS = "Set up your own e-mail settings first";
const NO_SMS_SAYS = "Set up your own SMS settings first";
const OWN_EMAIL = { fromEmail: "water@example.test", fromName: "Hodan Water", apiKey: ` ${FAKE.resendKey} ` };
const OWN_SMS = { username: "hodan-water", apiPassword: FAKE.smsPassword, senderId: "HODANWATER" };
/** What every settings answer says of an outside provider of C with settings of its own. */
const OWN_SETTINGS = { useCompanyDefaults: false, isOwnCompanyUtility: false, isPersisted: true, parentCompanyId: C, parentCompanyName: "Hamar Homes", inheritedFrom: null };
const ISO_NOW = "2026-12-10T09:00:00.000Z";
const AT_NOW = expect.stringMatching(/^2026-12-10T09:00:00(\.0+)?$/);
const DLR_URL = "https://api.example.test/api/v1/webhooks/hormuud/dlr?token=";
const smsShown = (username: string, senderId: string) => ({ configured: true, cryptoConfigured: true, username, senderId, hasPassword: true, lastVerifiedAt: ISO_NOW });
/** The waste company's seeded WhatsApp settings as they are answered. */
const WASTE_WHATSAPP = {
  connectionMode: "web", configured: true, enabled: true, webStatus: "ready", linkedPhone: "252615550188", linkedPushName: "Old Waste", lastConnectedAt: "2026-12-01T00:00:00.000Z",
  phoneNumberId: null, businessAccountId: null, hasAccessToken: false, webhookVerifyToken: "<masked>", lastVerifiedAt: null,
};
/** An answer with each secret it holds masked (the rule of the recordings). */
const masked = (answer: Answer) => fakes.maskSecrets(answer.body) as Record<string, any>;
const decrypted = async (stored: unknown) => (await import("@/utils/sms-credentials-crypto")).decryptSmsSecret(String(stored));

const cases: SaveRouteCase[] = [
  // ------------------------------------------------------------------ meter readings billed on Invoices
  {
    route: "POST /financial/utility-charges",
    body: READING,
    status: 201,
    money: true,
    audit: [],
    writes: { utility_charge: "+1", invoice: "+1", document_number_counter: "~1", journal_entry: "+1", journal_line: "+3" },
    strangers: { [FOREIGN_ADMIN]: [400, "Unit has no active lease with a tenant to bill"], [FOREIGN_MANAGER]: [403, "Building not in your assignments"], [OTHER_BUILDING]: [403, "Building not in your assignments"] },
    async saved({ changes, app, answer }) {
      const [charge] = changes.utility_charge.added;
      const [invoice] = changes.invoice.added;
      expect(charge).toMatchObject({ id: answer.body?.data.id, company_id: C, unit_id: UNIT.h1, lease_id: LEASE.h1, tenant_id: TENANT.h1, utility_company_id: PROVIDER.power, type: "ELECTRICITY", previous_reading: 1000, current_reading: 1150.25, units_used: 150.25, rate_per_unit: 0.4, amount: 60.1, invoice_id: invoice.id, is_deleted: false });
      expect(invoice).toMatchObject({ company_id: C, lease_id: LEASE.h1, unit_id: UNIT.h1, tenant_id: TENANT.h1, is_utility_only: true, rent_amount: 0, electricity_amount: 60.1, total_amount: 60.1, paid_amount: 0, balance: 60.1 });
      expect(changes.journal_entry.added[0]).toMatchObject({ company_id: C, source_id: invoice.id, total_amount: 60.1 });
      expect(debited(await booked(app, changes))).toBe(6010);
    },
    refuses: [
      { why: "no Unit", body: { ...READING, unitId: undefined }, status: 400, error: /^\{"unitId":/ },
      { why: "a kind of service that is not one", body: { ...READING, type: "GAS" }, status: 400, error: /^\{"type":/ },
      { why: "a negative reading", body: { ...READING, currentReading: -1 }, status: 400, error: /^\{"currentReading":/ },
      { why: "a period that ends before it starts", body: { ...READING, periodEnd: "2026-10-31" }, status: 400, error: "Period end must be on or after period start" },
      { why: "a reading below the last one", body: { ...READING, currentReading: 999 }, status: 400, error: "Current reading (999) is lower than the previous reading (1000)" },
      { why: "no reading", body: { ...READING, currentReading: undefined }, status: 400, error: "Current reading is required" },
      { why: "a period already charged", body: { ...READING, type: "WATER", currentReading: 10 }, status: 409, error: "This unit already has a water charge for that period" },
      { why: "a period before the Unit was in Property Management", body: { ...READING, periodStart: "2025-11-01", periodEnd: "2025-11-30" }, status: 409, error: OUTSIDE_PM_SAYS },
      { why: "a Unit of another Building", body: { ...READING, unitId: UNIT.b1 }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  },
  {
    route: "POST /financial/utility-charges/bulk",
    body: BULK_READINGS,
    status: 201,
    money: true,
    audit: [],
    writes: { utility_charge: "+2", invoice: "+2", document_number_counter: "~1", journal_entry: "+2", journal_line: "+5" },
    strangers: { [FOREIGN_ADMIN]: [400, /"createdCount":0,"failedCount":2,.*Unit has no active lease with a tenant to bill/], [FOREIGN_MANAGER]: [400, /"createdCount":0,"failedCount":2,.*Building not in your assignments/], [OTHER_BUILDING]: [400, /"createdCount":0,"failedCount":2,.*Building not in your assignments/] },
    async saved({ changes, answer }) {
      expect(answer.body?.data).toMatchObject({ createdCount: 2, failedCount: 0 });
      const byType = Object.fromEntries(changes.utility_charge.added.map((c) => [c.type, c]));
      expect(byType.WASTE).toMatchObject({ unit_id: UNIT.h1, utility_company_id: PROVIDER.waste, amount: 5.25, current_reading: null });
      expect(byType.ELECTRICITY).toMatchObject({ unit_id: UNIT.h1, utility_company_id: PROVIDER.power, previous_reading: 1000, current_reading: 1100, amount: 40 });
      expect(changes.invoice.added.map((i) => [i.is_utility_only, i.total_amount, i.electricity_amount, i.waste_amount]).sort()).toEqual([[true, 40, 40, null], [true, 5.25, null, 5.25]]);
      for (const c of changes.utility_charge.added) expect(changes.invoice.added.map((i) => i.id)).toContain(c.invoice_id);
    },
    refuses: [
      { why: "no reading at all", body: { ...BULK_READINGS, charges: [] }, status: 400, error: /^\{"charges":/ },
      { why: "no period", body: { ...BULK_READINGS, periodStart: undefined }, status: 400, error: /^\{"periodStart":/ },
      { why: "a period already charged", body: { ...BULK_READINGS, charges: [{ unitId: UNIT.h1, type: "WATER", currentReading: 3 }], periodStart: "2026-11-02", periodEnd: "2026-11-27" }, status: 400, error: /This unit already has a water charge for that period/ },
      { why: "another Company's Unit", body: { ...BULK_READINGS, charges: [{ unitId: UNIT.foreign, type: "WASTE" }] }, status: 400, error: /"failedCount":1/ },
    ],
  },
  {
    route: "POST /financial/utility-charges/invoice-pending",
    body: { leaseId: LEASE.h2 },
    status: 201,
    money: true,
    audit: [],
    writes: { utility_charge: "~2", invoice: "+1", document_number_counter: "~1", journal_entry: "+1", journal_line: "+2" },
    strangers: { [FOREIGN_ADMIN]: [404, "Lease not found"], [FOREIGN_MANAGER]: [403, "Building not in your assignments"], [OTHER_BUILDING]: [403, "Building not in your assignments"] },
    async saved({ changes, app, answer }) {
      const [invoice] = changes.invoice.added;
      expect(invoice).toMatchObject({ id: answer.body?.data.invoiceId, invoice_number: answer.body?.data.invoiceNumber, company_id: C, lease_id: LEASE.h2, is_utility_only: true, water_amount: 12.5, waste_amount: 5.25, total_amount: 17.75, balance: 17.75 });
      expect(changes.utility_charge.changed.map((c) => [c.after.id, c.after.invoice_id]).sort()).toEqual([[CHARGE.h2Water, invoice.id], [CHARGE.h2Waste, invoice.id]].sort());
      expect(changes.journal_entry.added[0]).toMatchObject({ company_id: C, source_id: invoice.id, total_amount: 17.75 });
      expect(debited(await booked(app, changes))).toBe(1775);
    },
    refuses: [
      { why: "no lease", body: {}, status: 400, error: /^\{"leaseId":/ },
      { why: "a lease with nothing waiting", body: { leaseId: LEASE.h1 }, status: 400, error: "No waiting service bills to invoice" },
      { why: "another Company's lease", body: { leaseId: LEASE.foreign }, status: 404, error: "Lease not found", mounts: ["admin"] },
      { why: "a lease of another Building", body: { leaseId: LEASE.b1 }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  },
  {
    route: "DELETE /financial/utility-charges/:chargeId",
    params: { chargeId: CHARGE.h2Water },
    status: 200,
    audit: [],
    writes: { utility_charge: "~1" },
    strangers: { ...foreignSays(404, "Service bill not found"), [OTHER_BUILDING]: [403, "Building not in your assignments"] },
    saved({ changes }) {
      expect(changes.utility_charge.changed[0].after).toMatchObject({ id: CHARGE.h2Water, is_deleted: true, invoice_id: null });
    },
    refuses: [
      { why: "a charge already on an Invoice", params: { chargeId: CHARGE.h1Billed }, status: 400, error: "This charge is already on an invoice; edit or cancel the invoice instead" },
      { why: "another Company's charge", params: { chargeId: CHARGE.foreign }, status: 404, error: "Service bill not found" },
      { why: "a charge of another Building", params: { chargeId: CHARGE.b1 }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  },
  // ------------------------------------------------------------------ Service Providers and their logins
  {
    route: "POST /utility-companies",
    mounts: ["admin"],
    body: NEW_PROVIDER,
    status: 201,
    audit: { action: "CREATE", entity_type: "UTILITY_COMPANY" },
    writes: { utility_company: "+1", utility_company_building: "+1", user: "+1", user_utility_company: "+1" },
    strangers: OWN_RECORD,
    saved({ changes, answer }) {
      const [provider] = changes.utility_company.added;
      expect(provider).toMatchObject({ id: answer.body?.data.id, company_id: C, name: "Shabelle Power", type: "ELECTRICITY", is_own_company_utility: false, rate_per_unit: 0.6, unit_label: "KW", buying_rate: null, is_active: true, is_deleted: false });
      expect(changes.utility_company_building.added).toEqual([{ utility_company_id: provider.id, building_id: HODAN }]);
      const [login] = changes.user.added;
      expect(login).toMatchObject({ company_id: C, email: "hodan.ali@example.test", role: "UTILITY_ADMIN", utility_company_id: provider.id, is_active: true });
      expect(String(login.password)).not.toContain(NEW_PROVIDER.initialUser.password);
      expect(changes.user_utility_company.added).toEqual([{ user_id: login.id, utility_company_id: provider.id }]);
    },
    refuses: [
      { why: "no name", body: { ...NEW_PROVIDER, name: "" }, status: 400, error: '{"name":["Name is required"]}' },
      { why: "a kind of service that is not one", body: { ...NEW_PROVIDER, type: "GAS" }, status: 400, error: /^\{"type":/ },
      { why: "a short password", body: { ...NEW_PROVIDER, initialUser: { ...NEW_PROVIDER.initialUser, password: "short" } }, status: 400, error: /^\{"initialUser":/ },
      { why: "a new login and an existing one", body: { ...NEW_PROVIDER, assignExistingUserId: UTIL.id }, status: 400, error: '{"assignExistingUserId":["Provide either a new user or an existing user to assign, not both"]}' },
      { why: "an address in use in another Company", body: { ...NEW_PROVIDER, initialUser: { ...NEW_PROVIDER.initialUser, email: UTIL_D.email } }, status: 400, error: "Email already registered" },
      { why: "another Company's login", body: { ...NEW_PROVIDER, initialUser: undefined, assignExistingUserId: UTIL_D.id }, status: 400, error: "Selected user is not an active service provider admin in this company" },
      { why: "another Company's Supplier", body: { ...NEW_PROVIDER, isOwnCompanyUtility: true, supplierId: SUPPLIER.foreign }, status: 400, error: "Supplier not found" },
    ],
  },
  {
    route: "PUT /utility-companies/:utilityCompanyId",
    mounts: ["admin"],
    params: { utilityCompanyId: PROVIDER.waterCo },
    body: { ratePerUnit: 2.25, contactPerson: "Hodan Ali", assignedBuildingIds: [HODAN, BAKARA, D_BUILDING] },
    status: 200,
    audit: { action: "UPDATE", entity_type: "UTILITY_COMPANY", entity_id: PROVIDER.waterCo },
    writes: { utility_company: "~1", utility_company_building: "+1" },
    strangers: foreignSays(404, "Service provider not found"),
    saved({ changes }) {
      expect(changes.utility_company.changed[0].after).toMatchObject({ id: PROVIDER.waterCo, rate_per_unit: 2.25, contact_person: "Hodan Ali", name: "Hodan Water", type: "WATER" });
      expect(changes.utility_company_building.added).toEqual([{ utility_company_id: PROVIDER.waterCo, building_id: BAKARA }]);
    },
    refuses: [
      { why: "a negative rate", body: { ratePerUnit: -1 }, status: 400, error: /^\{"ratePerUnit":/ },
      { why: "an empty name", body: { name: "" }, status: 400, error: /^\{"name":/ },
      { why: "another Company's provider", params: { utilityCompanyId: PROVIDER.foreignCo }, status: 404, error: "Service provider not found" },
      { why: "a provider removed", params: { utilityCompanyId: PROVIDER.gone }, status: 404, error: "Service provider not found" },
    ],
  },
  {
    route: "DELETE /utility-companies/:utilityCompanyId",
    mounts: ["admin"],
    params: { utilityCompanyId: PROVIDER.oldCo },
    status: 200,
    audit: { action: "DELETE", entity_type: "UTILITY_COMPANY", entity_id: PROVIDER.oldCo },
    writes: { utility_company: "~1", user: "~1", user_utility_company: "-1" },
    strangers: foreignSays(404, "Service provider not found"),
    saved({ changes }) {
      expect(changes.utility_company.changed[0].after).toMatchObject({ id: PROVIDER.oldCo, is_deleted: true, is_active: false });
      expect(changes.user.changed[0].after).toMatchObject({ id: UTIL_OLD.id, is_deleted: true, utility_company_id: null });
      expect(changes.user_utility_company.removed).toEqual([{ user_id: UTIL_OLD.id, utility_company_id: PROVIDER.oldCo }]);
    },
    refuses: [
      { why: "another Company's provider", params: { utilityCompanyId: PROVIDER.foreignCo }, status: 404, error: "Service provider not found" },
      { why: "a provider removed", params: { utilityCompanyId: PROVIDER.gone }, status: 404, error: "Service provider not found" },
    ],
  },
  {
    route: "POST /utility-companies/:utilityCompanyId/users",
    mounts: ["admin"],
    params: { utilityCompanyId: PROVIDER.powerCo },
    body: NEW_LOGIN,
    status: 201,
    audit: { action: "CREATE", entity_type: "USER" },
    writes: { user: "+1", user_utility_company: "+1" },
    strangers: foreignSays(404, "Service provider not found"),
    saved({ changes, answer }) {
      const [login] = changes.user.added;
      expect(login).toMatchObject({ id: answer.body?.data.id, company_id: C, name: "Mahad Ali", email: "mahad@example.test", role: "UTILITY_ADMIN", phone: "+252615550121", utility_company_id: PROVIDER.powerCo, is_active: true });
      expect(changes.user_utility_company.added).toEqual([{ user_id: login.id, utility_company_id: PROVIDER.powerCo }]);
    },
    refuses: [
      { why: "no address", body: { ...NEW_LOGIN, email: undefined }, status: 400, error: '{"email":["Email is required"]}' },
      { why: "a short password", body: { ...NEW_LOGIN, password: "short" }, status: 400, error: /^\{"password":\["Password must be at least 10 characters"/ },
      { why: "an address in use in another Company", body: { ...NEW_LOGIN, email: UTIL_D.email }, status: 400, error: "Email already registered" },
      { why: "a login of the provider already", body: { assignExistingUserId: UTIL_BOTH.id }, status: 400, error: "User is already assigned to this service provider" },
      { why: "another Company's login", body: { assignExistingUserId: UTIL_D.id }, status: 400, error: "Selected user is not an active service provider admin in this company" },
      { why: "a login that is not a service provider's", body: { assignExistingUserId: MANAGER.id }, status: 400, error: "Selected user is not an active service provider admin in this company" },
      { why: "another Company's provider", params: { utilityCompanyId: PROVIDER.foreignCo }, status: 404, error: "Service provider not found" },
    ],
  },
  {
    route: "PUT /utility-companies/:utilityCompanyId/users/:userId",
    mounts: ["admin"],
    params: { utilityCompanyId: PROVIDER.waterCo, userId: UTIL_BOTH.id },
    body: { name: "Bashir Omar", phone: "+252615550122", email: "BASHIR@example.test" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: UTIL_BOTH.id },
    writes: { user: "~1" },
    strangers: foreignSays(404, "Service provider not found"),
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: UTIL_BOTH.id, name: "Bashir Omar", phone: "+252615550122", email: UTIL_BOTH.email, is_active: true });
    },
    refuses: [
      { why: "another address", body: { email: "someone@example.test" }, status: 409, error: /^This user's e-mail address is their login/ },
      {
        why: "a new password",
        body: { password: "another-long-password" },
        status: 403,
        error:
          "A password cannot be set for a utility admin here. This system holds money for them - a balance, a deposit, or a share owed out - so signing in as them is signing in to their money, and an administrator resetting the password leaves a record that says a password was reset, not that somebody then acted as them. " +
          "They will be able to set their own password from a link once company e-mail is configured. Until then, a locked-out account is deactivated and re-created rather than taken over.",
      },
      { why: "a login of another provider", params: { utilityCompanyId: PROVIDER.waterCo, userId: UTIL_OTHER.id }, status: 404, error: "User not found" },
      { why: "another Company's login", params: { utilityCompanyId: PROVIDER.waterCo, userId: UTIL_D.id }, status: 404, error: "User not found" },
      { why: "another Company's provider", params: { utilityCompanyId: PROVIDER.foreignCo, userId: UTIL_D.id }, status: 404, error: "Service provider not found" },
    ],
  },
  {
    route: "DELETE /utility-companies/:utilityCompanyId/users/:userId",
    mounts: ["admin"],
    params: { utilityCompanyId: PROVIDER.powerCo, userId: UTIL_BOTH.id },
    status: 200,
    audit: { action: "DELETE", entity_type: "USER", entity_id: UTIL_BOTH.id },
    writes: { user: "~1", user_utility_company: "-1" },
    strangers: foreignSays(404, "Service provider not found"),
    saved({ changes }) {
      expect(changes.user_utility_company.removed).toEqual([{ user_id: UTIL_BOTH.id, utility_company_id: PROVIDER.powerCo }]);
      // The login stays the water company's and stays active: only its list of providers lost one, so nothing on its row
      // changes but the time.
      const [{ before, after }] = changes.user.changed;
      expect(after).toMatchObject({ id: UTIL_BOTH.id, utility_company_id: PROVIDER.waterCo, is_active: true, is_deleted: false });
      expect({ ...after, updated_at: null }).toEqual({ ...before, updated_at: null });
    },
    refuses: [
      { why: "a login of another provider", params: { utilityCompanyId: PROVIDER.powerCo, userId: UTIL.id }, status: 404, error: "User not found" },
      { why: "another Company's login", params: { utilityCompanyId: PROVIDER.powerCo, userId: UTIL_D.id }, status: 404, error: "User not found" },
      { why: "another Company's provider", params: { utilityCompanyId: PROVIDER.foreignCo, userId: UTIL_D.id }, status: 404, error: "Service provider not found" },
    ],
  },
  // ------------------------------------------------------------------ Bulk Bills of in-house providers
  {
    route: "POST /bulk-utility-bills",
    mounts: ["admin"],
    body: NEW_BULK,
    status: 201,
    money: true,
    audit: [],
    writes: { bulk_utility_bill: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays(404, "Service Provider not found"),
    async saved({ changes, app, answer }) {
      expect(changes.bulk_utility_bill.added[0]).toMatchObject({ id: answer.body?.data.id, company_id: C, utility_company_id: PROVIDER.power, building_id: HODAN, utility_type: "ELECTRICITY", usage: 800, buying_rate: 0.25, total_amount: 200, paid_amount: 0, balance: 200, status: "UNPAID", supplier_id: SUPPLIER.own, reference: "INV-2026-12" });
      expect(changes.journal_entry.added[0]).toMatchObject({ source_type: "BULK_UTILITY_BILL", total_amount: 200 });
      expect(Object.keys(await booked(app, changes))).toEqual(["BULK_UTILITY_BILL"]);
    },
    refuses: [
      { why: "no provider", body: { ...NEW_BULK, utilityCompanyId: undefined }, status: 400, error: "Choose the Service Provider" },
      { why: "no Building", body: { ...NEW_BULK, buildingId: undefined }, status: 400, error: "Choose the Building" },
      { why: "a provider that is not in-house", body: { ...NEW_BULK, utilityCompanyId: PROVIDER.powerCo }, status: 400, error: "Bulk Bills are only for in-house Service Providers" },
      { why: "a period that ends before it starts", body: { ...NEW_BULK, periodEnd: "2026-11-30" }, status: 400, error: "Period end must be on or after the period start" },
      { why: "a negative usage", body: { ...NEW_BULK, usage: -1 }, status: 400, error: "Usage cannot be negative" },
      { why: "a period already billed", body: { ...NEW_BULK, periodStart: "2026-11-15" }, status: 400, error: /^Hodan Towers already has a Own power bill for 2026-11-01 to 2026-11-28/ },
      { why: "another Company's provider", body: { ...NEW_BULK, utilityCompanyId: PROVIDER.foreign }, status: 404, error: "Service Provider not found" },
      { why: "another Company's Building", body: { ...NEW_BULK, buildingId: D_BUILDING }, status: 404, error: "Building not found" },
    ],
  },
  {
    route: "POST /bulk-utility-bills/:billId/cancel",
    mounts: ["admin"],
    params: madeId("billId", "bulkNov"),
    body: REASON,
    status: 200,
    money: true,
    audit: [],
    writes: { bulk_utility_bill: "~1", journal_entry: "+1 ~1", journal_line: "+2" },
    strangers: foreignSays(404, "Bulk Bill not found"),
    async saved({ changes, app }) {
      expect(changes.bulk_utility_bill.changed[0].after).toMatchObject({ id: made.bulkNov, status: "CANCELLED", balance: 0, paid_amount: 0, cancel_reason: REASON.reason, cancelled_by_id: ADMIN.id });
      const lines = Object.values(await booked(app, changes)).flat();
      expect(lines.reduce((n, l) => n + cents(l.split(" ").pop()), 0)).toBe(0);
    },
    refuses: [
      { why: "no reason", body: { reason: " " }, status: 400, error: "A reason is required to cancel" },
      { why: "a bill with a payment", params: madeId("billId", "bulkOct"), status: 400, error: "This bill has payments. Cancel its payments first." },
      { why: "a bill cancelled already", params: madeId("billId", "bulkCancelled"), status: 409, error: "This bill is already cancelled" },
      { why: "another Company's bill", params: madeId("billId", "foreignBulk"), status: 404, error: "Bulk Bill not found" },
    ],
  },
  // ------------------------------------------------------------------ the service provider portal
  {
    route: "POST /bills",
    mounts: ["utility"],
    body: NEW_BILL,
    status: 201,
    audit: [],
    writes: { utility_bill: "+1" },
    strangers: OWN_RECORD,
    saved({ changes, answer }) {
      // From the draft's reading of 130: 20 m³ at 2, and the 120 the draft and the sent bill still ask.
      expect(changes.utility_bill.added[0]).toMatchObject({
        id: answer.body?.data.id, company_id: C, utility_company_id: PROVIDER.waterCo, utility_customer_id: CUSTOMER.h1, unit_id: UNIT.h1, tenant_id: TENANT.h1, created_by_id: UTIL.id,
        previous_reading: 130, current_reading: 150, units_used: 20, rate_per_unit: 2, unit_label: "m³", usage_cost: 40, previous_balance: 120, total_amount: 160, status: "DRAFT",
      });
      expect(String(changes.utility_bill.added[0].bill_number)).toMatch(/^Bill-\d{2}-\d{4}$/);
    },
    refuses: [
      { why: "no Unit", body: { ...NEW_BILL, unitId: undefined }, status: 400, error: "Validation failed" },
      { why: "no reading", body: { ...NEW_BILL, currentReading: undefined }, status: 400, error: "Current reading is required" },
      { why: "a reading below the last one", body: { ...NEW_BILL, currentReading: 120 }, status: 400, error: "Current reading cannot be less than previous reading" },
      { why: "a Unit of a Building the provider does not serve", body: { ...NEW_BILL, unitId: UNIT.b1 }, status: 403, error: "This unit's building is not assigned to your service provider" },
      { why: "another Company's Unit", body: { ...NEW_BILL, unitId: UNIT.foreign }, status: 403, error: "This unit's building is not assigned to your service provider" },
    ],
  },
  {
    route: "POST /bills/bulk",
    mounts: ["utility"],
    body: { billingPeriodStart: "2026-12-01", billingPeriodEnd: "2026-12-31", dueDate: "2026-12-25", bills: [{ unitId: UNIT.h1, currentReading: 150 }, { unitId: UNIT.h2, currentReading: 12.5 }] },
    status: 201,
    audit: [],
    writes: { utility_bill: "+2", utility_customer: "+1" },
    strangers: OWN_RECORD,
    saved({ changes }) {
      const [customer] = changes.utility_customer.added;
      expect(customer).toMatchObject({ company_id: C, utility_company_id: PROVIDER.waterCo, unit_id: UNIT.h2, tenant_id: TENANT.h2, building_id: HODAN });
      const byUnit = Object.fromEntries(changes.utility_bill.added.map((b) => [b.unit_id, b]));
      expect(byUnit[UNIT.h1]).toMatchObject({ utility_customer_id: CUSTOMER.h1, previous_reading: 130, current_reading: 150, usage_cost: 40, previous_balance: 120, total_amount: 160, status: "DRAFT" });
      expect(byUnit[UNIT.h2]).toMatchObject({ utility_customer_id: customer.id, previous_reading: 0, current_reading: 12.5, usage_cost: 25, previous_balance: 0, total_amount: 25, status: "DRAFT" });
    },
    refuses: [
      { why: "no bill", body: { bills: [] }, status: 400, error: "Validation failed" },
      { why: "one Unit twice", body: { bills: [{ unitId: UNIT.h1, currentReading: 150 }, { unitId: UNIT.h1, currentReading: 160 }] }, status: 400, error: "Duplicate units in bulk submission" },
      { why: "a Unit of a Building the provider does not serve", body: { bills: [{ unitId: UNIT.b1, currentReading: 150 }] }, status: 403, error: `Unit ${UNIT.b1}: This unit's building is not assigned to your service provider` },
    ],
  },
  {
    route: "PUT /bills/:billId",
    mounts: ["utility"],
    params: { billId: BILL.draft },
    body: { currentReading: 140, notes: "Read again" },
    status: 200,
    audit: [],
    writes: { utility_bill: "~1" },
    strangers: { [FOREIGN_UTILITY]: [404, "Bill not found"], [OTHER_PROVIDER]: [404, "Bill not found"] },
    saved({ changes }) {
      expect(changes.utility_bill.changed[0].after).toMatchObject({ id: BILL.draft, previous_reading: 100, current_reading: 140, units_used: 40, usage_cost: 80, total_amount: 80, notes: "Read again", status: "DRAFT" });
    },
    refuses: [
      { why: "a reading below the previous one", body: { currentReading: 90 }, status: 400, error: "Current reading cannot be less than previous reading" },
      { why: "a negative reading", body: { currentReading: -1 }, status: 400, error: "Validation failed" },
      { why: "a bill paid", params: { billId: BILL.paid }, status: 409, error: /^This bill is paid, so its amounts cannot be changed/ },
      { why: "a bill cancelled", params: { billId: BILL.cancelled }, status: 400, error: "Cancelled bills cannot be edited" },
      { why: "another Company's bill", params: { billId: BILL.foreign }, status: 404, error: "Bill not found" },
    ],
  },
  {
    route: "POST /bills/:billId/send",
    mounts: ["utility"],
    params: { billId: BILL.draft },
    status: 200,
    audit: [],
    writes: { utility_bill: "~1" },
    strangers: { [FOREIGN_UTILITY]: [404, "Bill not found"], [OTHER_PROVIDER]: [404, "Bill not found"] },
    saved({ changes, app }) {
      expect(changes.utility_bill.changed[0].after).toMatchObject({ id: BILL.draft, status: "SENT", total_amount: 60 });
      expect(changes.utility_bill.changed[0].after.sent_at).not.toBeNull();
      expect(app.sent).toEqual([]);
    },
    refuses: [
      { why: "a bill sent already, with no channel to send it by", params: { billId: BILL.sent }, status: 400, error: "Use channel delivery to resend an already-sent bill" },
      { why: "a bill paid", params: { billId: BILL.paid }, status: 400, error: "Only draft or sent bills can be delivered to the tenant" },
      { why: "a bill cancelled", params: { billId: BILL.cancelled }, status: 400, error: "Only draft or sent bills can be delivered to the tenant" },
      { why: "a channel that is not set up", body: { channels: ["email"] }, status: 400, error: EMAIL_SAYS },
      { why: "a PDF that is not one", body: { ...SMS, ...NOT_A_PDF }, status: 400, error: NOT_A_PDF_SAYS },
      { why: "another Company's bill", params: { billId: BILL.foreign }, status: 404, error: "Bill not found" },
    ],
  },
  {
    route: "POST /bills/:billId/mark-paid",
    mounts: ["utility"],
    params: { billId: BILL.draft },
    body: { amount: 60, method: "MOBILE", reference: "EVC-1234" },
    status: 200,
    audit: [],
    writes: { utility_bill: "~1" },
    strangers: { [FOREIGN_UTILITY]: [404, "Bill not found"], [OTHER_PROVIDER]: [404, "Bill not found"] },
    saved({ changes }) {
      expect(changes.utility_bill.changed[0].after).toMatchObject({ id: BILL.draft, status: "PAID", paid_amount: 60, paid_method: "MOBILE", paid_reference: "EVC-1234", total_amount: 60 });
      expect(changes.utility_bill.changed[0].after.paid_at).not.toBeNull();
    },
    refuses: [
      { why: "no method", body: { amount: 60 }, status: 400, error: /^\{"method":/ },
      { why: "an amount of nothing", body: { amount: 0, method: "CASH" }, status: 400, error: "Record the amount that was received. Nothing was changed." },
      { why: "more than the bill", body: { amount: 60.01, method: "CASH" }, status: 400, error: "This bill is 60; 60.01 is more than that. Nothing was changed." },
      { why: "part of the bill", body: { amount: 59.99, method: "CASH" }, status: 400, error: /^This bill is 60 and 59.99 is part of it\. A part payment cannot be recorded yet/ },
      { why: "a bill paid already", params: { billId: BILL.paid }, status: 400, error: "Only unpaid bills can be marked paid" },
      { why: "a bill cancelled", params: { billId: BILL.cancelled }, status: 400, error: "Only unpaid bills can be marked paid" },
      { why: "another Company's bill", params: { billId: BILL.foreign }, status: 404, error: "Bill not found" },
    ],
  },
  {
    route: "DELETE /bills/:billId",
    mounts: ["utility"],
    params: { billId: BILL.sent },
    status: 200,
    audit: [],
    writes: { utility_bill: "~1" },
    strangers: { [FOREIGN_UTILITY]: [404, "Bill not found"], [OTHER_PROVIDER]: [404, "Bill not found"] },
    saved({ changes }) {
      expect(changes.utility_bill.changed[0].after).toMatchObject({ id: BILL.sent, status: "CANCELLED", is_voided: true });
    },
    refuses: [
      { why: "a bill paid", params: { billId: BILL.paid }, status: 409, error: /^This bill is paid, so it cannot be cancelled/ },
      { why: "a bill cancelled already", params: { billId: BILL.cancelled }, status: 400, error: "Bill is already cancelled" },
      { why: "another Company's bill", params: { billId: BILL.foreign }, status: 404, error: "Bill not found" },
    ],
  },
  {
    route: "POST /bills/:billId/send-reminder",
    mounts: ["utility"],
    params: { billId: BILL.sent },
    body: SMS,
    status: 200,
    audit: [],
    writes: { sms_message: "+1", outbound_message: "+1" },
    strangers: { [FOREIGN_UTILITY]: [404, "Bill not found"], [OTHER_PROVIDER]: [404, "Bill not found"] },
    saved({ changes, app }) {
      oneSms(changes, app, /Bill-26-0003/);
    },
    refuses: [
      { why: "no channel", body: { channels: [] }, status: 400, error: "Validation failed" },
      { why: "a channel that is not set up", body: { channels: ["email"] }, status: 400, error: EMAIL_SAYS },
      { why: "a bill not sent yet", params: { billId: BILL.draft }, status: 400, error: "This bill has not been sent yet, so there is nothing to remind the tenant of. Send the bill instead. Nothing was sent." },
      { why: "a bill paid", params: { billId: BILL.paid }, status: 400, error: "This bill is paid, so no reminder is sent. Nothing was sent." },
      { why: "a bill cancelled", params: { billId: BILL.cancelled }, status: 400, error: "This bill is cancelled, so no reminder is sent. Nothing was sent." },
      { why: "a PDF that is not one", body: { ...SMS, ...NOT_A_PDF }, status: 400, error: NOT_A_PDF_SAYS },
      { why: "another Company's bill", params: { billId: BILL.foreign }, status: 404, error: "Bill not found" },
    ],
  },
  {
    route: "POST /units/:unitId/send-pending-statement",
    mounts: ["utility"],
    params: { unitId: UNIT.h1 },
    body: SMS,
    status: 200,
    audit: [],
    writes: { sms_message: "+1", outbound_message: "+1" },
    // Another Company's provider cannot see the Unit; the power company has no unpaid bills on it.
    strangers: { [FOREIGN_UTILITY]: [404, "Unit not found"], [OTHER_PROVIDER]: [404, NO_UNPAID_BILLS_SAYS] },
    saved({ changes, app }) {
      // The draft (December, 60) and the sent bill (November, 60, due 15 November) of the water company; not the paid or the cancelled one.
      oneSms(changes, app, /^Hi Tenant of h1, service reminder: \$120\.00 due \(2 bill\(s\)\) for H1 at Hodan Towers\. Due Nov 15, 2026\. - Hodan Water$/);
    },
    refuses: [
      { why: "no channel", body: { channels: [] }, status: 400, error: "Validation failed" },
      { why: "a channel that is not set up", body: { channels: ["email"] }, status: 400, error: EMAIL_SAYS },
      { why: "a PDF that is not one", body: { ...SMS, ...NOT_A_PDF }, status: 400, error: NOT_A_PDF_SAYS },
      { why: "a Unit with no unpaid bills of the provider", params: { unitId: UNIT.h2 }, status: 404, error: NO_UNPAID_BILLS_SAYS },
      { why: "a Unit of a Building the provider does not serve, with a bill of its own there", params: { unitId: UNIT.b1 }, status: 404, error: "Unit not found" },
      { why: "another Company's Unit", params: { unitId: UNIT.foreign }, status: 404, error: "Unit not found" },
    ],
  },
  // ------------------------------------------------------------------ the portal's settings: each provider its own
  {
    route: "PUT /active-company",
    mounts: ["utility"],
    actor: UTIL_BOTH,
    body: { utilityCompanyId: PROVIDER.powerCo },
    status: 200,
    audit: [],
    writes: { user: "~1" },
    strangers: { [FOREIGN_UTILITY]: [403, NOT_ASSIGNED_SAYS], [OTHER_PROVIDER]: null },
    saved({ changes, answer }) {
      const [{ before, after }] = changes.user.changed;
      expect(before).toMatchObject({ id: UTIL_BOTH.id, utility_company_id: PROVIDER.waterCo });
      expect(after).toEqual({ ...before, utility_company_id: PROVIDER.powerCo, updated_at: after.updated_at });
      expect(answer.body).toEqual({
        success: true,
        data: [
          { id: PROVIDER.powerCo, name: "Banadir Power", type: "ELECTRICITY", ratePerUnit: 0.5, fixedAmount: null, unitLabel: "KW", isActiveContext: true },
          { id: PROVIDER.waterCo, name: "Hodan Water", type: "WATER", ratePerUnit: 2, fixedAmount: null, unitLabel: "m³", isActiveContext: false },
        ],
        message: "Active service provider updated",
      });
    },
    refuses: [
      { why: "no provider", body: {}, status: 400, error: "Validation failed" },
      { why: "a provider of the Company he is not assigned to", body: { utilityCompanyId: PROVIDER.oldCo }, status: 403, error: NOT_ASSIGNED_SAYS },
      { why: "another Company's provider", body: { utilityCompanyId: PROVIDER.foreignCo }, status: 403, error: NOT_ASSIGNED_SAYS },
      { why: "a provider that was removed", body: { utilityCompanyId: PROVIDER.gone }, status: 403, error: NOT_ASSIGNED_SAYS },
      { why: "an id that is not an id", body: { utilityCompanyId: "not-an-id" }, status: 403, error: NOT_ASSIGNED_SAYS },
    ],
  },
  {
    route: "PUT /settings",
    mounts: ["utility"],
    // The fixed fee is a waste provider's: a water provider's is ignored.
    body: { ratePerUnit: "2.25", fixedAmount: 9, unitLabel: "cubic metre", paymentInstructions: "EVC 5550199", isOwnCompanyUtility: true, companyId: D },
    status: 200,
    audit: [],
    writes: { utility_company: "~1" },
    strangers: OWN_RECORD,
    saved({ changes, answer }) {
      const [{ before, after }] = changes.utility_company.changed;
      expect(before.id).toBe(PROVIDER.waterCo);
      expect(after).toEqual({ ...before, rate_per_unit: 2.25, unit_label: "cubic metre", payment_instructions: "EVC 5550199", updated_at: after.updated_at });
      expect(answer.body).toEqual({ success: true, data: { id: PROVIDER.waterCo, name: "Hodan Water", type: "WATER", ratePerUnit: 2.25, fixedAmount: null, unitLabel: "cubic metre", paymentInstructions: "EVC 5550199", isOwnCompanyUtility: false } });
    },
    refuses: [
      { why: "a negative rate", body: { ratePerUnit: -1 }, status: 400, error: "Validation failed" },
      { why: "a rate that is not a number", body: { ratePerUnit: "two" }, status: 400, error: "Validation failed" },
      { why: "no unit label", body: { unitLabel: "" }, status: 400, error: "Validation failed" },
      { why: "a unit label over 20 characters", body: { unitLabel: "x".repeat(21) }, status: 400, error: "Validation failed" },
      { why: "payment instructions over 2000 characters", body: { paymentInstructions: "x".repeat(2001) }, status: 400, error: "Validation failed" },
    ],
  },
  {
    route: "PUT /settings/email",
    mounts: ["utility"],
    body: OWN_EMAIL,
    status: 200,
    audit: [],
    writes: { utility_company_integration_settings: "+1" },
    strangers: OWN_RECORD,
    async saved({ changes, answer }) {
      const [row] = changes.utility_company_integration_settings.added;
      expect(row).toMatchObject({ company_id: C, utility_company_id: PROVIDER.waterCo, from_name: "Hodan Water", email_address: "water@example.test", email_password: null, email_last_verified_at: AT_NOW });
      expect(await decrypted(row.resend_api_key_encrypted)).toBe(FAKE.resendKey);
      expect(answer.body).toEqual({
        success: true,
        data: { ...OWN_SETTINGS, id: row.id, provider: "resend", configured: true, fromEmail: "water@example.test", fromName: "Hodan Water", hasApiKey: true, emailLastVerifiedAt: ISO_NOW, domainHint: expect.any(String), readOnly: false },
      });
    },
    refuses: [
      { why: "an address that is not one", body: { ...OWN_EMAIL, fromEmail: "water" }, status: 400, error: /^\{"fromEmail":/ },
      { why: "a key that is not text", body: { ...OWN_EMAIL, apiKey: 5 }, status: 400, error: /^\{"apiKey":/ },
      { why: "back to the Company's settings, which are not an outside provider's", body: { useCompanyDefaults: true }, status: 400, error: NO_REVERT_SAYS },
    ],
  },
  {
    // The waste company has its own e-mail settings; the message goes from the address stored, not from the one sent.
    route: "POST /settings/email/test",
    mounts: ["utility"],
    actor: UTIL_OLD,
    body: { to: "someone@example.test", message: "Hello", fromEmail: "sent@example.test" },
    status: 200,
    audit: [],
    writes: { utility_company_integration_settings: "~1" },
    strangers: { [FOREIGN_UTILITY]: [400, NO_EMAIL_SAYS], [OTHER_PROVIDER]: [400, NO_EMAIL_SAYS] },
    saved({ changes, answer, app }) {
      const [{ before, after }] = changes.utility_company_integration_settings.changed;
      expect(before).toMatchObject({ utility_company_id: PROVIDER.oldCo, email_last_verified_at: null });
      expect(after).toEqual({ ...before, email_last_verified_at: AT_NOW, updated_at: after.updated_at });
      expect(app.sent).toEqual([{ provider: "resend", from: "Old Waste <waste@example.test>", to: ["someone@example.test"], subject: "Sukaan test email" }]);
      expect(answer.body).toEqual({ success: true, message: "Test email sent successfully", data: { messageId: "fake-email-1", accepted: ["someone@example.test"], rejected: [] } });
    },
    refuses: [
      { why: "an address that is not one", body: { to: "someone", message: "Hello" }, status: 400, error: /^\{"to":/ },
      { why: "no message", body: { to: "someone@example.test" }, status: 400, error: /^\{"message":/ },
      { why: "the mail provider refuses it", body: { to: "someone@example.test", message: "Hello", subject: "REFUSED" }, status: 400, error: "The fake provider refused this e-mail" },
    ],
  },
  {
    route: "PUT /settings/pdf",
    mounts: ["utility"],
    body: { pdfSubtitle: " Clean water ", pdfAccentColor: "#0F766E", pdfLogoWidth: "900", pdfShowLogo: false, pdfTaxId: "", utilityCompanyId: PROVIDER.powerCo },
    status: 200,
    audit: [],
    writes: { utility_company_pdf_settings: "+1" },
    strangers: OWN_RECORD,
    saved({ changes, answer }) {
      const [row] = changes.utility_company_pdf_settings.added;
      expect(row).toMatchObject({ company_id: C, utility_company_id: PROVIDER.waterCo, pdf_subtitle: "Clean water", pdf_accent_color: "#0f766e", pdf_brand_color: "#2563eb", pdf_logo_width: 180, pdf_logo_height: 56, pdf_show_logo: false, pdf_tax_id: null });
      expect(answer.body).toMatchObject({ success: true, data: { settings: { id: row.id, utilityCompanyId: PROVIDER.waterCo, pdfSubtitle: "Clean water", pdfAccentColor: "#0f766e", pdfLogoWidth: 180, pdfShowLogo: false, pdfTaxId: null }, isPersisted: true, isOwnCompanyUtility: false, usesParentDefaults: false } });
    },
    refuses: [
      { why: "a subtitle that is not text", body: { pdfSubtitle: 5 }, status: 400, error: "pdfSubtitle must be a string" },
      { why: "a subtitle over 240 characters", body: { pdfSubtitle: "x".repeat(241) }, status: 400, error: "pdfSubtitle must be 240 characters or fewer" },
      { why: "a yes or no that is neither", body: { pdfShowLogo: "yes" }, status: 400, error: "pdfShowLogo must be a boolean" },
      { why: "a width that is not a number", body: { pdfLogoWidth: "wide" }, status: 400, error: "pdfLogoWidth must be a number" },
      { why: "a colour no text reads on", body: { pdfBrandColor: "#facc15" }, status: 400, error: /^pdfBrandColor: / },
    ],
  },
  {
    route: "PUT /settings/sms",
    mounts: ["utility"],
    body: { ...OWN_SMS, dlrWebhookSecret: FAKE.dlrSecret },
    status: 200,
    audit: [],
    writes: { utility_company_sms_settings: "~1" },
    strangers: OWN_RECORD,
    async saved({ changes, answer }) {
      const [{ before, after }] = changes.utility_company_sms_settings.changed;
      expect(before.utility_company_id).toBe(PROVIDER.waterCo);
      expect(after).toEqual({ ...before, username: "hodan-water", sender_id: "HODANWATER", api_password_encrypted: expect.any(String), dlr_webhook_secret: FAKE.dlrSecret, last_verified_at: AT_NOW, updated_at: after.updated_at });
      expect(await decrypted(after.api_password_encrypted)).toBe(FAKE.smsPassword);
      expect(masked(answer)).toEqual({ success: true, data: { ...OWN_SETTINGS, ...smsShown("hodan-water", "HODANWATER"), dlrWebhookSecretSet: true, dlrWebhookUrlHint: `${DLR_URL}<masked>`, readOnly: false } });
    },
    refuses: [
      { why: "a username that is not text", body: { username: 5 }, status: 400, error: /^\{"username":/ },
      { why: "a sender id of spaces", body: { senderId: " " }, status: 400, error: /^\{"senderId":/ },
      { why: "back to the Company's settings, which are not an outside provider's", body: { useCompanyDefaults: true }, status: 400, error: NO_REVERT_SAYS },
    ],
  },
  {
    // It asks the SMS provider for a token with the password stored, and writes nothing.
    route: "POST /settings/sms/test",
    mounts: ["utility"],
    body: {},
    status: 200,
    audit: [],
    writes: {},
    strangers: { [FOREIGN_UTILITY]: null, [OTHER_PROVIDER]: [400, NO_SMS_SAYS] },
    saved({ answer, app }) {
      expect(app.sent).toEqual([]);
      expect(answer.body).toEqual({ success: true, message: "Connection OK — Hormuud token issued successfully.", data: { provider: "hormuud", expiresInSec: 3600 } });
    },
    refuses: [
      { why: "a password that is not text", body: { username: "hodan-water", apiPassword: 5 }, status: 400, error: /^\{"apiPassword":/ },
      { why: "a password the SMS provider refuses", body: { username: "hodan-water", apiPassword: FAKE.smsPasswordRefused }, status: 400, error: "Hormuud auth failed: invalid_grant" },
    ],
  },
  {
    route: "POST /settings/sms/send-test",
    mounts: ["utility"],
    body: { toPhone: "+252615550199", message: "Hello" },
    status: 200,
    audit: [],
    writes: {},
    strangers: { [FOREIGN_UTILITY]: null, [OTHER_PROVIDER]: [400, NO_SMS_SAYS] },
    saved({ answer, app }) {
      expect(app.sent).toEqual([{ provider: "hormuud", to: "615550199", senderid: "WATER", message: "Hello" }]);
      expect(answer.body).toEqual({ success: true, message: "Test SMS submitted to Hormuud API" });
    },
    refuses: [
      { why: "no number", body: { message: "Hello" }, status: 400, error: /^\{"toPhone":/ },
      { why: "no message", body: { toPhone: "+252615550199", message: " " }, status: 400, error: /^\{"message":/ },
      { why: "a number that is not one", body: { toPhone: "nobody", message: "Hello" }, status: 400, error: "Invalid phone number" },
      { why: "the SMS provider refuses it", body: { toPhone: "+252615550199", message: "REFUSED" }, status: 400, error: "Invalid Sender ID." },
    ],
  },
  {
    // The waste company's phone is linked; the others' are not.
    route: "PUT /settings/whatsapp",
    mounts: ["utility"],
    actor: UTIL_OLD,
    body: { enabled: false },
    status: 200,
    audit: [],
    writes: { utility_company_whats_app_settings: "~1" },
    strangers: { [FOREIGN_UTILITY]: [400, NOT_LINKED_SAYS], [OTHER_PROVIDER]: [400, NOT_LINKED_SAYS] },
    saved({ changes, answer }) {
      const [{ before, after }] = changes.utility_company_whats_app_settings.changed;
      expect(before).toMatchObject({ utility_company_id: PROVIDER.oldCo, enabled: true });
      expect(after).toEqual({ ...before, enabled: false, updated_at: after.updated_at });
      expect(masked(answer)).toEqual({ success: true, data: { ...OWN_SETTINGS, ...WASTE_WHATSAPP, enabled: false, readOnly: false } });
    },
    refuses: [
      { why: "neither on nor off", body: { enabled: "yes" }, status: 400, error: /^\{"enabled":/ },
      { why: "back to the Company's settings, which are not an outside provider's", body: { enabled: true, useCompanyDefaults: true }, status: 400, error: NO_REVERT_SAYS },
    ],
  },
  {
    // It reads no body, so there is no bad input to refuse.
    route: "POST /settings/whatsapp/web/connect",
    mounts: ["utility"],
    status: 200,
    audit: [],
    writes: { utility_company_whats_app_settings: "+1" },
    strangers: OWN_RECORD,
    saved({ changes, answer }) {
      expect(changes.utility_company_whats_app_settings.added[0]).toMatchObject({ company_id: C, utility_company_id: PROVIDER.waterCo, connection_mode: "web", enabled: false, web_status: "initializing", web_client_id: `utility_${PROVIDER.waterCo}`, linked_phone: null });
      expect(masked(answer)).toMatchObject({ success: true, message: "Scan the QR code with WhatsApp on your phone", data: { ...OWN_SETTINGS, webStatus: "qr", qrCode: "<masked>", configured: false, enabled: false, linkedPhone: null, readOnly: false } });
    },
    refuses: [],
  },
  {
    // It reads no body, so there is no bad input to refuse.
    route: "POST /settings/whatsapp/web/disconnect",
    mounts: ["utility"],
    actor: UTIL_OLD,
    status: 200,
    audit: [],
    writes: { utility_company_whats_app_settings: "~1" },
    strangers: OWN_RECORD,
    saved({ changes, answer }) {
      const [{ before, after }] = changes.utility_company_whats_app_settings.changed;
      expect(before).toMatchObject({ utility_company_id: PROVIDER.oldCo, web_status: "ready", linked_phone: "252615550188" });
      expect(after).toEqual({ ...before, web_status: "disconnected", linked_phone: null, linked_push_name: null, enabled: false, last_connected_at: null, updated_at: after.updated_at });
      expect(answer.body).toEqual({ success: true, message: "WhatsApp Web disconnected", data: { ...OWN_SETTINGS, isPersisted: false, connectionMode: "web", configured: false, enabled: false, webStatus: "disconnected", linkedPhone: null, linkedPushName: null, readOnly: false } });
    },
    refuses: [],
  },
  {
    route: "POST /settings/whatsapp/send-test",
    mounts: ["utility"],
    actor: UTIL_OLD,
    body: { toPhone: "0615550199", message: "Hello" },
    status: 200,
    audit: [],
    writes: {},
    strangers: { [FOREIGN_UTILITY]: [400, NOT_CONNECTED_SAYS], [OTHER_PROVIDER]: [400, NOT_CONNECTED_SAYS] },
    saved({ answer, app }) {
      expect(app.sent).toEqual([{ provider: "whatsapp", to: "252615550199@c.us", message: "Hello" }]);
      expect(answer.body).toEqual({ success: true, message: "Test WhatsApp message sent successfully" });
    },
    refuses: [
      { why: "no number", body: { message: "Hello" }, status: 400, error: /^\{"toPhone":/ },
      { why: "no message", body: { toPhone: "0615550199" }, status: 400, error: /^\{"message":/ },
      { why: "a number that is not one", body: { toPhone: "nobody", message: "Hello" }, status: 400, error: "Invalid phone number" },
    ],
  },
];

// ------------------------------------------------------------------ more than one request

const ok = async (answer: Promise<Answer>, status = 200) => {
  const a = await answer;
  expect(a.status, a.text).toBe(status);
  return a;
};
const changesOfRun = async (app: SaveRouteApp, work: () => Promise<unknown>): Promise<Changes> => {
  const before = await app.rows();
  await work();
  return changesOf(before, await app.rows());
};

/** Every table stays as it was. */
const nothingChanged = (changes: Changes) =>
  expect(Object.entries(changes).filter(([, t]) => t.added.length + t.removed.length + t.changed.length > 0).map(([table]) => table)).toEqual([]);

/** Every settings request, each one saving or sending; in this order each finds what it needs. */
const EVERY_SETTING: Array<[method: string, path: string, body?: object]> = [
  ["PUT", "/settings", { unitLabel: "litre" }],
  ["PUT", "/settings/email", OWN_EMAIL],
  ["POST", "/settings/email/test", { to: "someone@example.test", message: "Hello" }],
  ["PUT", "/settings/pdf", { pdfSubtitle: "Clean water" }],
  ["PUT", "/settings/sms", OWN_SMS],
  ["POST", "/settings/sms/test", {}],
  ["POST", "/settings/sms/send-test", { toPhone: "0615550199", message: "Hello" }],
  ["POST", "/settings/whatsapp/web/connect"],
  ["PUT", "/settings/whatsapp", { enabled: false }],
  ["POST", "/settings/whatsapp/send-test", { toPhone: "0615550199", message: "Hello" }],
  ["POST", "/settings/whatsapp/web/disconnect"],
];

const also = [
  {
    title: "a settings request that names a provider the sender is not assigned to, of his Company or of another: only his own provider's settings are read and changed",
    async run(app: SaveRouteApp) {
      const seen = new Set<string>();
      for (const other of [PROVIDER.oldCo, PROVIDER.foreignCo]) {
        for (const way of ["header", "query"] as const) {
          for (const [method, to, body] of EVERY_SETTING) {
            if (to.endsWith("/web/connect")) fakes.control.nextStart = "ready";
            app.sent.length = 0;
            const why = `${method} ${to}, ${other} named in the body and the ${way}`;
            let answer!: Answer;
            const changes = await changesOfRun(app, async () => {
              answer = await app.request(UTIL, method, `/utility${to}${way === "query" ? `?utilityCompanyId=${other}` : ""}`, { ...body, utilityCompanyId: other }, way === "header" ? forProvider(other) : undefined);
            });
            expect(answer.status, `${why}: ${answer.text}`).toBe(200);
            for (const [table, { added, changed, removed }] of Object.entries(changes)) {
              seen.add(table);
              for (const row of [...added, ...removed, ...changed.map((c) => c.after)]) expect(table === "utility_company" ? row.id : row.utility_company_id, `${why}: ${table}`).toBe(PROVIDER.waterCo);
            }
            for (const theirs of [other, "Old Waste", "waste@example.test", "252615550188", "Lido Water"]) expect(answer.text, why).not.toContain(theirs);
            if (to.endsWith("/email/test")) expect(app.sent, why).toMatchObject([{ from: "Hodan Water <water@example.test>" }]);
            if (to.endsWith("/sms/send-test")) expect(app.sent, why).toMatchObject([{ senderid: "HODANWATER" }]);
          }
        }
      }
      expect([...seen].sort()).toEqual(["utility_company", "utility_company_integration_settings", "utility_company_pdf_settings", "utility_company_sms_settings", "utility_company_whats_app_settings"]);
    },
  },
  {
    title: "a settings request of a login whose provider is switched off, or who has none, or whose Company is switched off: 403, and nothing changes",
    async run(app: SaveRouteApp) {
      const all = [["PUT", "/active-company", { utilityCompanyId: PROVIDER.waterCo }] as const, ...EVERY_SETTING];
      const refused = async (error: string, active = error) => {
        const changes = await changesOfRun(app, async () => {
          for (const [method, to, body] of all) expect(said(await ok(app.request(UTIL, method, `/utility${to}`, body), 403)), `${method} ${to}`).toBe(to === "/active-company" ? active : error);
        });
        nothingChanged(changes);
        expect(app.sent).toEqual([]);
      };
      await app.raw.$executeRawUnsafe(`UPDATE company SET is_active = false WHERE id = '${C}'`);
      await refused("Your company account is in read-only mode. Contact your administrator to renew or reactivate.");
      await app.raw.$executeRawUnsafe(`UPDATE company SET is_active = true WHERE id = '${C}'`);
      await app.raw.$executeRawUnsafe(`UPDATE utility_company SET is_active = false WHERE id = '${PROVIDER.waterCo}'`);
      await refused("Service provider is inactive", NOT_ASSIGNED_SAYS);
      await app.raw.$executeRawUnsafe(`UPDATE "user" SET utility_company_id = NULL WHERE id = '${UTIL.id}'`);
      await app.raw.$executeRawUnsafe(`DELETE FROM user_utility_company WHERE user_id = '${UTIL.id}'`);
      await refused("Service provider account not configured", NOT_ASSIGNED_SAYS);
    },
  },
  {
    title: "PUT /utility/settings: another of the sender's providers named in the body or the header, and a waste provider's fee",
    async run(app: SaveRouteApp) {
      const power = await changesOfRun(app, () => ok(app.request(UTIL_BOTH, "PUT", "/utility/settings", { utilityCompanyId: PROVIDER.powerCo, ratePerUnit: 0.75 })));
      expect(Object.keys(power)).toEqual(["utility_company"]);
      expect(power.utility_company.changed).toEqual([{ before: expect.objectContaining({ rate_per_unit: 0.5 }), after: expect.objectContaining({ id: PROVIDER.powerCo, rate_per_unit: 0.75 }) }]);
      const byHeader = await changesOfRun(app, () => ok(app.request(UTIL_BOTH, "PUT", "/utility/settings", { ratePerUnit: 0.8 }, forProvider(PROVIDER.powerCo))));
      expect(byHeader.utility_company.changed).toEqual([{ before: expect.objectContaining({ rate_per_unit: 0.75 }), after: expect.objectContaining({ id: PROVIDER.powerCo, rate_per_unit: 0.8 }) }]);
      const waste = await changesOfRun(app, () => ok(app.request(UTIL_OLD, "PUT", "/utility/settings", { fixedAmount: 7.5, ratePerUnit: 9 })));
      expect(waste.utility_company.changed).toEqual([{ before: expect.objectContaining({ fixed_amount: 3 }), after: expect.objectContaining({ id: PROVIDER.oldCo, fixed_amount: 7.5, rate_per_unit: null }) }]);
    },
  },
  {
    title: "PUT /utility/settings/email: a save that is refused for its key has changed the row already; a name alone keeps the key",
    async run(app: SaveRouteApp) {
      const put = async (who: Actor, body: object, status: number) => {
        let answer!: Answer;
        const changes = await changesOfRun(app, async () => void (answer = await ok(app.request(who, "PUT", "/utility/settings/email", body), status)));
        expect(Object.keys(changes)).toEqual(["utility_company_integration_settings"]);
        return { answer, ...changes.utility_company_integration_settings };
      };
      const noKey = await put(UTIL, { fromName: "Saved" }, 400);
      expect(noKey.answer.body).toEqual({ success: false, error: "Resend API key is required for custom service email settings" });
      expect(noKey.added).toEqual([expect.objectContaining({ company_id: C, utility_company_id: PROVIDER.waterCo, from_name: "Saved", email_address: null, resend_api_key_encrypted: null })]);
      const refused = await put(UTIL_OLD, { fromName: "Saved too", apiKey: FAKE.resendKeyRefused }, 400);
      expect(refused.answer.body).toEqual({ success: false, error: "API key is invalid" });
      expect(refused.changed).toHaveLength(1);
      expect(refused.changed[0].after).toMatchObject({ utility_company_id: PROVIDER.oldCo, from_name: "Saved too", email_last_verified_at: null });
      expect(await decrypted(refused.changed[0].after.resend_api_key_encrypted)).toBe(FAKE.resendKeyRefused);
      await put(UTIL_OLD, { apiKey: FAKE.resendKey }, 200);
      const [{ before, after }] = (await put(UTIL_OLD, { fromName: "Old Waste Ltd" }, 200)).changed;
      expect(after).toEqual({ ...before, from_name: "Old Waste Ltd", updated_at: after.updated_at });
    },
  },
  {
    title: "PUT /utility/settings/sms: the first save needs all three and makes a webhook secret; a password the provider refuses is 500 and changes nothing",
    async run(app: SaveRouteApp) {
      const put = (body: object, status: number) => ok(app.request(UTIL_OTHER, "PUT", "/utility/settings/sms", body), status);
      const { username, apiPassword, senderId } = OWN_SMS;
      nothingChanged(
        await changesOfRun(app, async () => {
          expect(said(await put({ apiPassword, senderId }, 400))).toBe("username is required");
          expect(said(await put({ username, apiPassword }, 400))).toBe("senderId is required");
          expect(said(await put({ username, senderId }, 400))).toBe("apiPassword is required for initial setup");
          expect(said(await ok(app.request(UTIL_OTHER, "POST", "/utility/settings/sms/send-test", { toPhone: "0615550199", message: "Hello", ...OWN_SMS }), 400))).toBe(NO_SMS_SAYS);
          expect(said(await put({ ...OWN_SMS, apiPassword: FAKE.smsPasswordRefused }, 500))).toBe("Hormuud auth failed: invalid_grant");
        }),
      );
      let answer!: Answer;
      const first = await changesOfRun(app, async () => void (answer = await put(OWN_SMS, 200)));
      expect(Object.keys(first)).toEqual(["utility_company_sms_settings"]);
      const [row] = first.utility_company_sms_settings.added;
      expect(row).toMatchObject({ company_id: C, utility_company_id: PROVIDER.powerCo, username, sender_id: senderId, dlr_webhook_secret: expect.stringMatching(/^[0-9a-f]{48}$/), last_verified_at: AT_NOW });
      expect(await decrypted(row.api_password_encrypted)).toBe(apiPassword);
      expect(masked(answer).data).toMatchObject({ dlrWebhookSecretSet: true, dlrWebhookUrlHint: `${DLR_URL}<masked>` });
      const second = await changesOfRun(app, async () => void (answer = await put({ senderId: "BANADIR", dlrWebhookSecret: "" }, 200)));
      const { after } = second.utility_company_sms_settings.changed[0];
      expect(after).toMatchObject({ id: row.id, username, sender_id: "BANADIR", dlr_webhook_secret: null });
      expect(await decrypted(after.api_password_encrypted)).toBe(apiPassword);
      expect(answer.body!.data).toMatchObject({ dlrWebhookSecretSet: false, dlrWebhookUrlHint: `${DLR_URL}<set_secret_in_portal>` });
    },
  },
  {
    title: "a key or a password saved while the server has no key to encrypt it with: 503, and nothing changes",
    async run(app: SaveRouteApp) {
      const key = process.env.SMS_CREDENTIALS_KEY;
      delete process.env.SMS_CREDENTIALS_KEY;
      try {
        nothingChanged(
          await changesOfRun(app, async () => {
            expect(said(await ok(app.request(UTIL, "PUT", "/utility/settings/email", OWN_EMAIL), 503))).toBe("SMS_CREDENTIALS_KEY is not configured for encrypting secrets.");
            expect(said(await ok(app.request(UTIL, "PUT", "/utility/settings/sms", OWN_SMS), 503))).toBe("SMS_CREDENTIALS_KEY is not set on the server; cannot store Hormuud credentials securely.");
          }),
        );
      } finally {
        process.env.SMS_CREDENTIALS_KEY = key;
      }
    },
  },
  {
    title: "a WhatsApp phone linked at once, linked already, restored, failed, recovered, and unlinked where none is",
    async run(app: SaveRouteApp) {
      const post = async (who: Actor, act: "connect" | "disconnect", status = 200) => {
        let answer!: Answer;
        const changes = await changesOfRun(app, async () => void (answer = await ok(app.request(who, "POST", `/utility/settings/whatsapp/web/${act}`), status)));
        expect(Object.keys(changes).filter((t) => t !== "utility_company_whats_app_settings")).toEqual([]);
        return { answer: masked(answer), rows: changes.utility_company_whats_app_settings };
      };
      // None to unlink: nothing is written.
      expect(await post(UTIL, "disconnect")).toMatchObject({ answer: { success: true, message: "WhatsApp Web disconnected" }, rows: undefined });
      // It does not start: 400, and the row made for it stays, waiting.
      fakes.control.nextStart = "fail";
      const failed = await post(UTIL, "connect", 400);
      expect(failed.answer).toEqual({ success: false, error: "The fake WhatsApp session did not start" });
      expect(failed.rows.added).toEqual([expect.objectContaining({ company_id: C, utility_company_id: PROVIDER.waterCo, web_status: "initializing", enabled: false })]);
      // An error after its QR code: the code is answered all the same.
      fakes.control.nextStart = "qr-then-throws";
      expect((await post(UTIL, "connect")).answer).toMatchObject({ success: true, message: "Scan the QR code with WhatsApp on your phone", data: { ...OWN_SETTINGS, webStatus: "qr", qrCode: "<masked>" } });
      fakes.control.nextStart = "ready";
      const linked = await post(UTIL, "connect");
      expect(linked.answer).toMatchObject({ message: "WhatsApp Web is connected", data: { webStatus: "ready", configured: true, enabled: true, linkedPhone: "252610000221" } });
      expect(linked.rows.changed[0].after).toMatchObject({ utility_company_id: PROVIDER.waterCo, web_status: "ready", enabled: true, linked_phone: "252610000221", linked_push_name: "Fake Phone", last_connected_at: AT_NOW });
      expect(await post(UTIL, "connect")).toMatchObject({ answer: { message: "WhatsApp Web is already connected" }, rows: undefined });
      // The waste company's phone was linked before the server started: its row stays as it is while the link is restored.
      expect(await post(UTIL_OLD, "connect")).toMatchObject({ answer: { message: "Restoring WhatsApp Web session…" }, rows: undefined });
      expect(app.sent).toEqual([]);
    },
  },
  {
    title: "an in-house provider: settings of its own are saved, then removed for the Company's; it shows no secret of the Company's, and its documents and phone are the Company's",
    async run(app: SaveRouteApp) {
      const at = { updated_at: day("2026-11-20") };
      await app.raw.$executeRawUnsafe(`UPDATE "user" SET utility_company_id = '${PROVIDER.water}' WHERE id = '${UTIL_OLD.id}'`);
      await app.raw.$executeRawUnsafe(`UPDATE user_utility_company SET utility_company_id = '${PROVIDER.water}' WHERE user_id = '${UTIL_OLD.id}'`);
      const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
      await app.insert("company_sms_settings", { id: C, company_id: C, username: "hamar", api_password_encrypted: encryptSmsSecret(FAKE.smsPassword), sender_id: "HAMAR", dlr_webhook_secret: FAKE.dlrSecret, ...at });
      await app.insert("company_whats_app_settings", { id: C, company_id: C, web_status: "ready", enabled: true, linked_phone: "252615550177", webhook_verify_token: FAKE.whatsappVerifyToken, ...at });
      await app.raw.$executeRawUnsafe(`UPDATE company_settings SET email_address = 'office@example.test', from_name = 'Hamar Homes', resend_api_key_encrypted = '${encryptSmsSecret(FAKE.resendKey)}' WHERE company_id = '${C}'`);
      const ask = async (method: string, to: string, body: object | undefined, status: number, writes: Record<string, [added: number, removed: number]>) => {
        let answer!: Answer;
        const changes = await changesOfRun(app, async () => void (answer = await ok(app.request(UTIL_OLD, method, `/utility/settings${to}`, body), status)));
        expect(Object.fromEntries(Object.entries(changes).map(([t, c]) => [t, [c.added.length, c.removed.length]])), `${method} ${to}`).toEqual(writes);
        for (const secret of [FAKE.dlrSecret, FAKE.whatsappVerifyToken]) expect(answer.text).not.toContain(secret);
        return answer.body as Record<string, any>;
      };
      expect((await ask("PUT", "/pdf", { pdfSubtitle: "Own" }, 400, {})).error).toBe('PDF branding inherits from your property company. Uncheck "Own service (our company)" in admin settings to customize PDF branding here.');
      expect((await ask("POST", "/whatsapp/web/disconnect", undefined, 400, {})).error).toBe("Using Hamar Homes WhatsApp settings. Switch to custom settings before disconnecting.");
      // With no settings of its own, a test goes out as the Company, and nothing of the Company's is written.
      await ask("POST", "/email/test", { to: "someone@example.test", message: "Hello" }, 200, {});
      await ask("POST", "/sms/test", {}, 200, {});
      await ask("POST", "/sms/send-test", { toPhone: "0615550199", message: "Hello" }, 200, {});
      await ask("POST", "/whatsapp/send-test", { toPhone: "0615550199", message: "Hello" }, 200, {});
      expect(app.sent).toMatchObject([{ provider: "resend", from: "Hamar Homes <office@example.test>" }, { provider: "hormuud", senderid: "HAMAR" }, { provider: "whatsapp" }]);
      const COMPANYS = { useCompanyDefaults: true, isOwnCompanyUtility: true, isPersisted: false, inheritedFrom: "Hamar Homes", readOnly: true };
      await ask("PUT", "/email", OWN_EMAIL, 200, { utility_company_integration_settings: [1, 0] });
      expect(await ask("PUT", "/email", { useCompanyDefaults: true }, 200, { utility_company_integration_settings: [0, 1] })).toMatchObject({ message: "Reverted to property company email settings", data: { ...COMPANYS, fromEmail: "office@example.test", hasApiKey: true } });
      await ask("PUT", "/sms", OWN_SMS, 200, { utility_company_sms_settings: [1, 0] });
      expect(await ask("PUT", "/sms", { useCompanyDefaults: true }, 200, { utility_company_sms_settings: [0, 1] })).toMatchObject({ message: "Reverted to property company SMS settings", data: { ...COMPANYS, username: "hamar", dlrWebhookUrlHint: `${DLR_URL}<set_secret_in_portal>` } });
      await ask("POST", "/whatsapp/web/connect", undefined, 200, { utility_company_whats_app_settings: [1, 0] });
      expect(await ask("PUT", "/whatsapp", { enabled: true, useCompanyDefaults: true }, 200, { utility_company_whats_app_settings: [0, 1] })).toMatchObject({ message: "Reverted to property company WhatsApp settings", data: { ...COMPANYS, linkedPhone: "252615550177", webhookVerifyToken: null } });
    },
  },
  {
    title: "a reading for days before the Unit was in Property Management: 409, with its code, and nothing changes",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const refused = await ok(app.request(ADMIN, "POST", "/admin/financial/utility-charges", { ...READING, periodStart: "2025-11-01", periodEnd: "2025-11-30" }), 409);
        expect(refused.body).toEqual({ success: false, error: OUTSIDE_PM_SAYS, code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" });
      });
      nothingChanged(changes);
    },
  },
  ...(["pending-bills", "statement-reminder-context"] as const).map((read) => ({
    title: `GET /utility/units/:unitId/${read}: 404 for a Unit of a Building the provider does not serve, 200 for one it serves`,
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        // b1 is in BAKARA, which the water company does not serve, though it has a bill of its own there.
        const refused = await ok(app.request(UTIL, "GET", `/utility/units/${UNIT.b1}/${read}`), 404);
        expect(refused.body).toEqual({ success: false, error: "Unit not found" });
        for (const shown of [TENANT_EMAIL.b1, "Tenant of b1", "615550101", "Bakara Plaza"]) expect(refused.text).not.toContain(shown);
        // Another Company's Unit gets the same answer.
        const foreign = await ok(app.request(UTIL, "GET", `/utility/units/${UNIT.foreign}/${read}`), 404);
        expect(foreign.body).toEqual({ success: false, error: "Unit not found" });
        // h1 is in HODAN, which it serves: the same read shows the Tenant's e-mail.
        const served = await ok(app.request(UTIL, "GET", `/utility/units/${UNIT.h1}/${read}`), 200);
        expect(served.text).toContain(TENANT_EMAIL.h1);
      });
      nothingChanged(changes);
    },
  })),
  {
    title: "a reading for a month whose rent Invoice is unpaid lands on that Invoice, and its books are posted again",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, () => ok(app.request(ADMIN, "POST", "/admin/financial/utility-charges", { ...READING, periodStart: "2026-12-01", periodEnd: "2026-12-10", currentReading: 1100 }), 201));
      expect(changes.utility_charge.added[0]).toMatchObject({ amount: 40, invoice_id: INVOICE.h1Dec });
      expect(changes.invoice.changed[0].after).toMatchObject({ id: INVOICE.h1Dec, rent_amount: 300, water_amount: 9, electricity_amount: 40, total_amount: 349, balance: 349 });
      expect(changes.invoice.added).toEqual([]);
      // Posted again: the Invoice's entry of 309 is reversed and one of 349 takes its place. The 40 of electricity is 25
      // owed to the power supplier (100 kWh at 0.25) and 15 the Company's own, beside the 9 of water.
      expect(changes.journal_entry.changed).toHaveLength(1);
      const [old] = changes.journal_entry.changed;
      expect(old.after).toMatchObject({ source_type: "INVOICE", source_id: INVOICE.h1Dec, total_amount: 309, reversed_at: expect.anything() });
      expect(old.before).toMatchObject({ reversed_at: null, reversed_by_id: null });
      expect(changes.journal_entry.added.map((e) => [e.source_id, e.total_amount, e.reversal_of_id]).sort()).toEqual([[INVOICE.h1Dec, 309, old.after.id], [INVOICE.h1Dec, 349, null]]);
      expect(changes.journal_entry.added.find((e) => e.reversal_of_id === old.after.id)?.id).toBe(old.after.reversed_by_id);
      expect(await booked(app, changes)).toEqual({
        INVOICE: ["RENT_INCOME -300", "RENT_RECEIVABLE 349", "UNCOLLECTED_SUPPLIER_UTILITY -25", "UTILITY_INCOME -24"],
        "INVOICE 2": ["RENT_INCOME 300", "RENT_RECEIVABLE -309", "UTILITY_INCOME 9"],
      });
    },
  },
  {
    title: "the same reading twice at once: one charge, one Invoice, and the second is refused",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("utility_charge", [0, 1].map(() => () => app.request(ADMIN, "POST", "/admin/financial/utility-charges", READING)));
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 201, 409]);
        expect(said(race.answers.find((a) => a.status === 409)!)).toBe("This unit already has a electricity charge for that period");
      });
      expect(changes.utility_charge.added).toHaveLength(1);
      expect(changes.invoice.added).toHaveLength(1);
    },
  },
  {
    title: "a lease's waiting charges invoiced twice at once: one Invoice, and the second finds nothing waiting",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("invoice", [0, 1].map(() => () => app.request(ADMIN, "POST", "/admin/financial/utility-charges/invoice-pending", { leaseId: LEASE.h2 })));
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 201, 400]);
        expect(said(race.answers.find((a) => a.status === 400)!)).toBe("No waiting service bills to invoice");
      });
      expect(changes.invoice.added).toHaveLength(1);
      expect(changes.invoice.added[0]).toMatchObject({ total_amount: 17.75 });
    },
  },
  {
    title: "a bill marked paid twice at once: paid once, and the second is told so",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("utility_bill", [0, 1].map(() => () => app.request(UTIL, "POST", `/utility/bills/${BILL.draft}/mark-paid`, { amount: 60, method: "CASH" })));
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 200, 409]);
        expect(said(race.answers.find((a) => a.status === 409)!)).toMatch(/^This bill was recorded as paid by someone else a moment ago/);
      });
      expect(changes.utility_bill.changed.map((c) => [c.after.id, c.after.status, c.after.paid_amount])).toEqual([[BILL.draft, "PAID", 60]]);
    },
  },
  {
    title: "a bill cancelled while it is marked paid, at once: one of the two, never both",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("utility_bill", [
          () => app.request(UTIL, "POST", `/utility/bills/${BILL.draft}/mark-paid`, { amount: 60, method: "CASH" }),
          () => app.request(UTIL, "DELETE", `/utility/bills/${BILL.draft}`),
        ]);
        expect(race.waited).toBe(2);
        expect(race.answers.map((a) => a.status).sort()).toEqual([200, 409]);
      });
      const [after] = changes.utility_bill.changed.map((c) => c.after);
      expect(["PAID", "CANCELLED"]).toContain(after.status);
      expect(after.status === "PAID" ? after.is_voided : after.paid_amount).toBeFalsy();
    },
  },
  {
    title: "the same Bulk Bill entered twice at once: one bill, one Journal Entry",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("bulk_utility_bill", [0, 1].map(() => () => app.request(ADMIN, "POST", "/admin/bulk-utility-bills", NEW_BULK)));
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 201, 400]);
      });
      expect(changes.bulk_utility_bill.added).toHaveLength(1);
      expect(changes.journal_entry.added).toHaveLength(1);
    },
  },
  {
    title: "a Bulk Bill cancelled twice at once: cancelled once, its entry reversed once",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("bulk_utility_bill", [0, 1].map(() => () => app.request(ADMIN, "POST", `/admin/bulk-utility-bills/${made.bulkNov}/cancel`, REASON)));
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 200, 409]);
      });
      expect(changes.journal_entry.added).toHaveLength(1);
      expect(changes.journal_line.added).toHaveLength(2);
      expect(changes.bulk_utility_bill.added).toEqual([]);
      expect(changes.bulk_utility_bill.changed.map((c) => [c.after.id, c.after.status, c.after.balance, c.after.paid_amount, c.after.cancel_reason, c.after.cancelled_by_id])).toEqual([[made.bulkNov, "CANCELLED", 0, 0, REASON.reason, ADMIN.id]]);
      const [entry] = changes.journal_entry.changed;
      expect(changes.journal_entry.changed.map((c) => [c.after.source_type, c.after.source_id, c.after.total_amount])).toEqual([["BULK_UTILITY_BILL", made.bulkNov, 210.6]]);
      expect(changes.journal_entry.added[0]).toMatchObject({ id: entry.after.reversed_by_id, source_type: "BULK_UTILITY_BILL", source_id: made.bulkNov, total_amount: 210.6, reversal_of_id: entry.after.id });
      expect(await booked(app, changes)).toEqual({ BULK_UTILITY_BILL: ["OWED_TO_UTILITY_PROVIDERS 210.6", "UTILITY_PURCHASES -210.6"] });
    },
  },
  {
    title: "the service bills of one Unit: a manager gets them for a Unit of his Building, and an empty list for a Unit of another",
    async run(app: SaveRouteApp) {
      const list = async (who: typeof ADMIN, mount: string, unit: string) => {
        const answer = await ok(app.request(who, "GET", `/${mount}/financial/utility-charges?unitId=${unit}`));
        return { ids: (answer.body!.data as Array<{ id: string }>).map((r) => r.id).sort(), total: (answer.body as unknown as { pagination: { totalItems: number } }).pagination.totalItems };
      };
      const ofH2 = [CHARGE.h2Waste, CHARGE.h2Water].sort();
      // The admin sees both Units' bills; so the rows are there to be seen.
      expect(await list(ADMIN, "admin", UNIT.h2)).toEqual({ ids: ofH2, total: 2 });
      expect(await list(ADMIN, "admin", UNIT.b1)).toEqual({ ids: [CHARGE.b1], total: 1 });
      // Each manager: his own Building's Unit, and nothing of the other's.
      expect(await list(MANAGER, "manager", UNIT.h2)).toEqual({ ids: ofH2, total: 2 });
      expect(await list(MANAGER, "manager", UNIT.b1)).toEqual({ ids: [], total: 0 });
      expect(await list(OTHER_MANAGER, "manager", UNIT.b1)).toEqual({ ids: [CHARGE.b1], total: 1 });
      expect(await list(OTHER_MANAGER, "manager", UNIT.h2)).toEqual({ ids: [], total: 0 });
      // Another Company's Unit, as before: nothing.
      expect(await list(MANAGER, "manager", UNIT.foreign)).toEqual({ ids: [], total: 0 });
      // With the Building named too, the Unit must be in it.
      const both = await ok(app.request(MANAGER, "GET", `/manager/financial/utility-charges?buildingId=${HODAN}&unitId=${UNIT.b1}`));
      expect(both.body!.data).toEqual([]);
    },
  },
  {
    title: "a Service Provider removed: its only login can no longer reach the portal",
    async run(app: SaveRouteApp) {
      await ok(app.request(ADMIN, "DELETE", `/admin/utility-companies/${PROVIDER.waterCo}`));
      const after = await ok(app.request(UTIL, "PUT", `/utility/bills/${BILL.draft}`, { currentReading: 140 }), 401);
      expect(said(after)).toBe("Invalid token. User not found.");
      expect((await app.rows()).utility_bill.find((b) => b.id === BILL.draft)).toMatchObject({ current_reading: 130 });
    },
  },
];

const GROUP = new RegExp(`^\\w+ /api/v1/(${[
  "(admin|manager)/financial/utility-charges(/|$)",
  "admin/utility-companies(/|$)",
  "admin/bulk-utility-bills(/context|/:billId(/cancel)?)?$",
  "utility/",
].join("|")})`);

// ------------------------------------------------------------------ the reads of the meter readings (ADR-060)

const WRONG_ROLE = { why: "a tenant is refused", actor: TENANT_USER };
const NOBODY = { why: "nobody signed in", actor: null };
const MANAGER_ON_ADMIN = { why: "a manager is refused the admin mount", actor: MANAGER, mounts: ["admin" as const] };
const OF_D = [
  { why: "another Company's admin sees its own only", actor: D_ADMIN, mounts: ["admin" as const] },
  { why: "another Company's manager sees its own only", actor: D_MANAGER, mounts: ["manager" as const] },
];
/** The module gate stops saves only: a read passes it. */
const OF_S = [
  { why: "the admin of a Company whose Property Management is suspended", actor: S_ADMIN, mounts: ["admin" as const] },
  { why: "the manager of a Company whose Property Management is suspended", actor: S_MANAGER, mounts: ["manager" as const] },
];
const REPORT = "type=WATER&month=2026-10";
const reads: ReadRouteCase[] = [
  {
    route: "GET /financial/utility-charges/units",
    asks: [
      { why: "every occupied Unit, with its rates and last readings" },
      { why: "of one Building", query: `buildingId=${HODAN}` },
      { why: "of one Unit", query: `unitId=${UNIT.h2}` },
      { why: "of a Building this manager has not", query: `buildingId=${BAKARA}` },
      { why: "of a Unit of a Building this manager has not", query: `unitId=${UNIT.b1}` },
      { why: "another Company's Building", query: `buildingId=${D_BUILDING}` },
      { why: "another Company's Unit", query: `unitId=${UNIT.foreign}` },
      { why: "bad input: a Building that is none", query: "buildingId=nonsense" },
      { why: "a manager of another Building sees its own only", actor: OTHER_MANAGER, mounts: ["manager"] },
      ...OF_D, ...OF_S, MANAGER_ON_ADMIN, WRONG_ROLE, NOBODY,
    ],
  },
  {
    route: "GET /financial/utility-charges/report",
    asks: [
      { why: "water, of a month with readings", query: REPORT },
      { why: "electricity, of a month with no billed reading", query: "type=ELECTRICITY&month=2026-10" },
      { why: "water of the month that is already invoiced", query: "type=WATER&month=2026-11" },
      { why: "of one Building", query: `${REPORT}&buildingId=${HODAN}` },
      { why: "of a Building this manager has not", query: `${REPORT}&buildingId=${BAKARA}` },
      { why: "another Company's Building", query: `${REPORT}&buildingId=${D_BUILDING}` },
      { why: "bad input: no type and no month" },
      { why: "bad input: a type that has no meter", query: "type=WASTE&month=2026-10" },
      { why: "bad input: a month that is none", query: "type=WATER&month=2026-13" },
      { why: "a manager of another Building sees its own only", actor: OTHER_MANAGER, mounts: ["manager"], query: REPORT },
      ...[...OF_D, ...OF_S].map((a) => ({ ...a, query: REPORT })), { ...MANAGER_ON_ADMIN, query: REPORT }, { ...WRONG_ROLE, query: REPORT }, { ...NOBODY, query: REPORT },
    ],
  },
  {
    route: "GET /financial/utility-charges",
    asks: [
      { why: "the first page" },
      { why: "waiting for an Invoice", query: "status=pending" },
      { why: "invoiced", query: "status=invoiced" },
      { why: "of one Unit", query: `unitId=${UNIT.h2}` },
      { why: "of one Building", query: `buildingId=${HODAN}` },
      { why: "of a Building this manager has not", query: `buildingId=${BAKARA}` },
      { why: "of a Unit of a Building this manager has not", query: `unitId=${UNIT.b1}` },
      { why: "of a Unit of a Building this manager has not, beside his own Building", query: `unitId=${UNIT.b1}&buildingId=${HODAN}` },
      { why: "another Company's Unit", query: `unitId=${UNIT.foreign}` },
      { why: "another Company's Building", query: `buildingId=${D_BUILDING}` },
      { why: "two a page, the second page", query: "page=2&limit=2" },
      { why: "bad input: a status that is none", query: "status=nonsense" },
      { why: "bad input: a page size over the most", query: "limit=201" },
      { why: "bad input: a page that is not a number", query: "page=abc" },
      { why: "a manager of another Building sees its own only", actor: OTHER_MANAGER, mounts: ["manager"] },
      ...OF_D, ...OF_S, MANAGER_ON_ADMIN, WRONG_ROLE, NOBODY,
    ],
  },
];
// ------------------------------------------------------------------ the reads of the service providers, their portal and the Bulk Bills

/** Every portal read is asked as the water company, the power company and both of one Company, another Company's provider, an admin and nobody. */
const PORTAL_ASKERS: ReadAsk[] = [
  { why: "another service provider of the Company", actor: UTIL_OTHER },
  { why: "a login of two service providers", actor: UTIL_BOTH },
  { why: "a login of two service providers, for the second of them", actor: UTIL_BOTH, query: `utilityCompanyId=${PROVIDER.powerCo}` },
  { why: "another Company's service provider", actor: UTIL_D },
  { why: "an admin is refused", actor: ADMIN },
  NOBODY,
];
/** What a request may name of a provider that is not the sender's. */
const OTHERS_PROVIDER: ReadAsk[] = [
  { why: "another service provider named in the query", query: `utilityCompanyId=${PROVIDER.powerCo}` },
  { why: "another Company's service provider named in the query", query: `utilityCompanyId=${PROVIDER.foreignCo}` },
];
const portal = (route: string, more: ReadAsk[] = [], params?: Record<string, string>): ReadRouteCase => ({
  route: `GET ${route}`,
  mounts: ["utility"],
  asks: [{ why: "the service provider's own" }, ...OTHERS_PROVIDER, ...PORTAL_ASKERS].map((a) => ({ ...a, params })).concat(more as never),
});
const ONE_BILL: ReadAsk[] = [
  { why: "a bill sent", params: { billId: BILL.sent } },
  { why: "a bill paid", params: { billId: BILL.paid } },
  { why: "a bill cancelled", params: { billId: BILL.cancelled } },
  { why: "a bill of its own for a Building it no longer serves", params: { billId: BILL.stray } },
  { why: "another Company's bill", params: { billId: BILL.foreign } },
  { why: "bad input: a bill that is none", params: { billId: "nonsense" } },
  { why: "bad input: an id that cannot be decoded", params: { billId: "%E0%A4%A" } },
  { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { billId: "%E0%A4%A" } },
];
const ONE_UNIT: ReadAsk[] = [
  { why: "a Unit with no bill", params: { unitId: UNIT.h2 } },
  { why: "a Unit of a Building it does not serve", params: { unitId: UNIT.b1 } },
  { why: "a Unit of a Building only the other provider of the login serves", actor: UTIL_BOTH, params: { unitId: UNIT.b1 } },
  { why: "another Company's Unit", params: { unitId: UNIT.foreign } },
  { why: "bad input: a Unit that is none", params: { unitId: "nonsense" } },
  { why: "bad input: an id that cannot be decoded", params: { unitId: "%E0%A4%A" } },
];
/** An admin's read of the Company's own records: another Company's admin, one whose Property Management is suspended (no gate here), a manager, a provider, nobody. */
const ADMIN_ASKERS: ReadAsk[] = [
  { why: "another Company's admin", actor: D_ADMIN },
  { why: "the admin of a Company whose Property Management is suspended", actor: S_ADMIN },
  { why: "a manager is refused", actor: MANAGER },
  { why: "a service provider is refused", actor: UTIL },
  NOBODY,
];
const adminRead = (route: string, more: ReadAsk[] = [], params?: Record<string, string>): ReadRouteCase => ({
  route: `GET ${route}`,
  mounts: ["admin"],
  asks: [...[{ why: "the Company's own" }, ...ADMIN_ASKERS].map((a) => ({ ...a, params })), ...more],
});
const madeBill = (of: keyof typeof made) => madeId("billId", of);
const ONE_PROVIDER: ReadAsk[] = [
  { why: "one with a login", params: { utilityCompanyId: PROVIDER.waterCo } },
  { why: "one removed", params: { utilityCompanyId: PROVIDER.gone } },
  { why: "another Company's", params: { utilityCompanyId: PROVIDER.foreign } },
  { why: "bad input: a provider that is none", params: { utilityCompanyId: "nonsense" } },
  { why: "bad input: an id that cannot be decoded", params: { utilityCompanyId: "%E0%A4%A" } },
];
/** The service provider portal and the admin's service providers and Bulk Bills (ADR-060, lane 6). */
const providerReads: ReadRouteCase[] = [
  portal("/property/buildings"),
  portal("/occupied-units", [
    { why: "of one Building", query: `buildingId=${HODAN}` },
    { why: "of a Building it does not serve", query: `buildingId=${BAKARA}` },
    { why: "another Company's Building", query: `buildingId=${D_BUILDING}` },
    { why: "of every provider of the login", actor: UTIL_BOTH, query: "scope=all-assigned" },
    { why: "of every provider of a login that has one", query: "scope=all-assigned" },
    { why: "bad input: a Building that is none", query: "buildingId=nonsense" },
  ]),
  portal("/units/:unitId/billing-context", ONE_UNIT, { unitId: UNIT.h1 }),
  portal("/units/:unitId/pending-bills", ONE_UNIT, { unitId: UNIT.h1 }),
  portal("/units/:unitId/statement-reminder-context", ONE_UNIT, { unitId: UNIT.h1 }),
  portal("/bills", [
    { why: "one status", query: "status=paid" },
    { why: "not paid", query: "status=unpaid" },
    { why: "one kind of service", query: "type=water" },
    { why: "a kind it does not sell", query: "type=ELECTRICITY" },
    { why: "of one customer", query: `customerId=${CUSTOMER.h1}` },
    { why: "of another Company's customer", query: `customerId=${CUSTOMER.foreign}` },
    { why: "bad input: a status that is none is left out", query: "status=nonsense" },
  ]),
  portal("/bills/:billId", ONE_BILL, { billId: BILL.draft }),
  portal("/bills/:billId/send-context", ONE_BILL, { billId: BILL.draft }),
  portal("/bills/:billId/reminder-context", ONE_BILL, { billId: BILL.draft }),
  adminRead("/utility-companies", [
    { why: "one kind of service", query: "type=WATER" },
    { why: "searched", query: "search=HODAN" },
    { why: "another Company's searched", query: "search=Lido" },
    { why: "one a page, the second page", query: "page=2&limit=1" },
    { why: "bad input: a kind that is none", query: "type=GAS" },
    { why: "bad input: a page that is none", query: "page=none" },
  ]),
  adminRead("/utility-companies/assignable-users", [{ why: "searched", query: "search=ubah" }, { why: "bad input: another Company named in the query changes nothing", query: `companyId=${D}` }]),
  adminRead("/utility-companies/:utilityCompanyId", ONE_PROVIDER, { utilityCompanyId: PROVIDER.power }),
  adminRead("/utility-companies/:utilityCompanyId/users", ONE_PROVIDER, { utilityCompanyId: PROVIDER.powerCo }),
  adminRead("/bulk-utility-bills/context", [{ why: "bad input: another Company named in the query changes nothing", query: `companyId=${D}` }]),
  adminRead("/bulk-utility-bills", [
    { why: "of one Building", query: `buildingId=${HODAN}` },
    { why: "another Company's Building", query: `buildingId=${D_BUILDING}` },
    { why: "of one provider", query: `utilityCompanyId=${PROVIDER.power}` },
    { why: "one status", query: "status=CANCELLED" },
    { why: "from a month to a month", query: "fromMonth=2026-10&toMonth=2026-10" },
    { why: "searched", query: "search=power" },
    { why: "bad input: a status that is none", query: "status=nonsense" },
    { why: "bad input: a month that is none", query: "fromMonth=nonsense" },
  ]),
  adminRead("/bulk-utility-bills/:billId", [
    { why: "one with a payment", params: madeBill("bulkOct") },
    { why: "one cancelled", params: madeBill("bulkCancelled") },
    { why: "another Company's", params: madeBill("foreignBulk") },
    { why: "bad input: a bill that is none", params: { billId: "nonsense" } },
    { why: "bad input: an id that cannot be decoded", params: { billId: "%E0%A4%A" } },
  ], madeBill("bulkNov")),
];

/** Reads of the group that NestJS served before: the portal's own settings (#233). */
const PORTAL_READS = Object.fromEntries(
  ["my-companies", "settings", "settings/email", "settings/pdf", "settings/pdf/context", "settings/sms", "settings/whatsapp"].map((p) => [`GET /api/v1/utility/${p}`, "Moved by issue #233: src/gateway/company-settings-b-handover.test.ts proves it."]),
);

/**
 * The module gate, on every save: the Company with its Property Management suspended is refused by the gate itself on
 * every route of a PM mount. The Service Providers and their Bulk Bills have no such gate, so there that Company is
 * answered as another Company is.
 */
const PM_GATED = /^\S+ \/financial\/utility-charges(\/|$)/;
const asked = cases.map((c) => (PM_GATED.test(c.route) || !c.strangers || !(FOREIGN_ADMIN in c.strangers) ? c : { ...c, strangers: { [NO_PM_ADMIN]: c.strangers[FOREIGN_ADMIN], ...c.strangers } }));

const NOT_SIGNED_IN = { who: "nobody signed in", actor: null, status: 401, error: "Access denied. No token provided." };
proveSaveRoutes({
  name: "utilities",
  group: GROUP,
  mounts: {
    admin: { actor: ADMIN, strangers: [{ who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: "Service bill not found" }, { who: NO_PM_ADMIN, actor: S_ADMIN, ...MODULE_DISABLED }, { who: "a manager", actor: MANAGER, status: 403, error: "Access denied. Insufficient permissions." }, NOT_SIGNED_IN] },
    manager: { actor: MANAGER, strangers: [{ who: FOREIGN_MANAGER, actor: D_MANAGER, status: 404, error: "Service bill not found" }, { who: NO_PM_MANAGER, actor: S_MANAGER, ...MODULE_DISABLED }, { who: OTHER_BUILDING, actor: OTHER_MANAGER, status: 403, error: "Building not in your assignments" }, { who: "a tenant", actor: TENANT_USER, status: 403, error: "Access denied. Insufficient permissions." }] },
    utility: { actor: UTIL, strangers: [{ who: FOREIGN_UTILITY, actor: UTIL_D, status: 404, error: "Bill not found" }, { who: OTHER_PROVIDER, actor: UTIL_OTHER, status: 404, error: "Bill not found" }, { who: "an admin", actor: ADMIN, status: 403, error: "Access denied. Insufficient permissions." }, NOT_SIGNED_IN] },
  },
  seed,
  cases: asked,
  also,
  named: {},
  // No answer of the group gives a key or a password back, stored or sent.
  scan: (answer) => {
    for (const secret of [FAKE.resendKey, FAKE.resendKeyRefused, FAKE.smsPassword, FAKE.smsPasswordRefused]) expect(answer.text).not.toContain(secret);
  },
  reads: {
    recording: path.join(__dirname, "__recordings__", "utility-reads.json"),
    cases: [...reads, ...providerReads],
    named: {
      ...PORTAL_READS,
      // ADR-060, lane 5: the Service Provider's dashboard moved with the reports and is asked in their test file.
      "GET /api/v1/utility/dashboard": "Asked in report-read-routes.postgres.test.ts, with the other dashboards.",
    },
  },
});
