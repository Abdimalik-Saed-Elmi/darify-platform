/**
 * THE SAVE ROUTES OF EXPENSES, INVOICES, OWNER INVOICES AND ACCOUNTING ON A REAL POSTGRESQL.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. A case is written once and runs on every
 * mount that serves it. After the cases, `also` proves what takes more than one request: an edit undoes the old figures
 * and makes the new ones once, a record undone leaves every figure where it was, and a run made twice makes nothing new.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "path";
import { expect } from "vitest";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { hexId } from "@/test-support/pg-race";
import { booked, changesOf, day, figures, proveSaveRoutes, said, type Actor, type Answer, type Changes, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";

const C = hexId(0xc0a); // Hamar Homes
const D = hexId(0xd0a); // another Company
const E = hexId(0xe0a); // a Company whose books hold nothing yet
const S = hexId(0xf0a); // a Company whose Property Management is suspended
const person = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa000 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = person(1, "Ahmed", "ADMIN", C);
const MANAGER = person(2, "Hassan", "MANAGER", C); // of HODAN
const OTHER_MANAGER = person(3, "Yusuf", "MANAGER", C); // of BAKARA
const D_ADMIN = person(4, "Farah", "ADMIN", D);
const D_MANAGER = person(5, "Liban", "MANAGER", D);
const E_ADMIN = person(6, "Idil", "ADMIN", E);
const TENANT_USER = person(7, "Amina", "TENANT", C);
const NIMCO = person(8, "Nimco", "PROPERTY_OWNER", C);
const FARTUN = person(9, "Fartun", "PROPERTY_OWNER", C);
const LUUL = person(10, "Luul", "PROPERTY_OWNER", C); // of a Unit in BAKARA
const D_OWNER = person(11, "Deeqa", "PROPERTY_OWNER", D);
const S_ADMIN = person(12, "Warsame", "ADMIN", S);
const S_MANAGER = person(13, "Hodan", "MANAGER", S);

const HODAN = hexId(0xb01);
const BAKARA = hexId(0xb02);
const D_BUILDING = hexId(0xb03);
const E_BUILDING = hexId(0xb04);
const S_BUILDING = hexId(0xb05);
const KEYS = ["nimco", "fartun", "company", "bakara", "foreign", "fresh"] as const;
type Key = (typeof KEYS)[number];
const ids = (from: number) => Object.fromEntries(KEYS.map((k, i) => [k, hexId(from + i)])) as Record<Key, string>;
const UNIT = ids(0x1001);
const TENANT = ids(0x2001);
const PERSON = ids(0x3001);
const LEASE = ids(0x4001);
const companyOf = (k: Key) => (k === "foreign" ? D : k === "fresh" ? E : C);
const buildingOf = (k: Key) => ({ nimco: HODAN, fartun: HODAN, company: HODAN, bakara: BAKARA, foreign: D_BUILDING, fresh: E_BUILDING })[k];

/** due: rent 400, nothing paid. part: 150.50 of its 400 is paid. paid: all of it. old and freshOld: dated before the books start. freshNew: dated after. */
const INVOICE = { due: hexId(0x7001), part: hexId(0x7002), paid: hexId(0x7003), cancelled: hexId(0x7004), bakara: hexId(0x7005), foreign: hexId(0x7006), old: hexId(0x7007), freshOld: hexId(0x7008), freshNew: hexId(0x7009) };
const PERIOD = { oct: hexId(0x6010), nov: hexId(0x6011), dec: hexId(0x6012) };
/**
 * till and mobile: a CASH account and a MOBILE_MONEY wallet that hold nothing, so they can pay for nothing (owner ruling,
 * 21 Dec 2026). emptyBank and fundedBank are BANK accounts that pay either way, warning when they go below zero; fundedBank
 * is given 500 by a Manual Journal in the one case that needs it, so its money is in the books too.
 */
const CASH = { bank: hexId(0x8001), mobile: hexId(0x8002), foreign: hexId(0x8003), till: hexId(0x8004), emptyBank: hexId(0x8005), fundedBank: hexId(0x8006) };
const METHOD = hexId(0x8101);
const CATEGORY = { repairs: hexId(0x8201), unused: hexId(0x8202), foreign: hexId(0x8203), off: hexId(0x8204) };
/** charged: 80 for NIMCO's Unit, taken from her balance. plain: 45.50 of the Company's own. */
const EXPENSE = { charged: hexId(0x8301), plain: hexId(0x8302), cancelled: hexId(0x8303), bakara: hexId(0x8304), foreign: hexId(0x8305) };
const LEDGER = { bank: hexId(0x8401), capital: hexId(0x8402), loans: hexId(0x8403), office: hexId(0x8404), receivable: hexId(0x8405), custom: hexId(0x8406), off: hexId(0x8407), foreignBank: hexId(0x8408), foreignCapital: hexId(0x8409), foreignLoans: hexId(0x840a), fundedBank: hexId(0x840b) };
const PROVIDER = { water: hexId(0x8501), power: hexId(0x8502), waste: hexId(0x8503) };
const SUPPLIER = { own: hexId(0x8601), foreign: hexId(0x8602) };
const NOBODY = hexId(0xffff);
/** Ids the app makes in the seed. */
const made = { journal: "", foreignJournal: "", expenseEntry: "", ownerInvoice: "", ownerInvoicePart: "", ownerInvoiceCancelled: "", ownerInvoiceBakara: "", ownerInvoiceForeign: "" };
const madeId = (param: string, of: keyof typeof made) => ({ get [param]() { return made[of]; } }) as Record<string, string>;

async function seed(app: SaveRouteApp) {
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  for (const [id, name, start] of [[C, "Hamar Homes", "2026-01-01"], [D, "Banadir Homes", "2026-01-01"], [E, "Daru Homes", "2026-06-01"], [S, "Jazeera Homes", "2026-01-01"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day(start), utility_supplier_version: 1, ...at });
    await add("platform_entitlements", { id, company_id: id, capability: "pm", source: "plan", status: id === S ? "suspended" : "active", starts_on: day("2026-01-01"), ...at });
    for (const kind of ["INVOICE", "RECEIPT"]) await add("document_number_counter", { id: `${kind}-${id}`, company_id: id, kind, period: kind === "INVOICE" ? "26" : "2026", last_number: 0, ...at });
  }
  for (const u of [ADMIN, MANAGER, OTHER_MANAGER, D_ADMIN, D_MANAGER, E_ADMIN, TENANT_USER, NIMCO, FARTUN, LUUL, D_OWNER, S_ADMIN, S_MANAGER]) {
    await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, phone: u.role === "PROPERTY_OWNER" ? "+252615550102" : null, ...at });
  }
  for (const [id, companyId, name, manager] of [[HODAN, C, "Hodan Towers", MANAGER], [BAKARA, C, "Bakara Plaza", OTHER_MANAGER], [D_BUILDING, D, "Lido House", D_MANAGER], [E_BUILDING, E, "Daru House", null], [S_BUILDING, S, "Jazeera House", S_MANAGER]] as const) {
    await add("building", { id, company_id: companyId, name, ...at });
    if (manager) await add("staff_assignment", { id, company_id: companyId, user_id: manager.id, building_id: id, role: "MANAGER", is_active: true, ...at });
  }
  // The Units of the three Owners of C pay 10% of their rent for the service, and these amounts a month to the Company.
  const owners = { nimco: [NIMCO, 35.5], fartun: [FARTUN, 24.25], bakara: [LUUL, 27.5], foreign: [D_OWNER, 21] } as const;
  const rent = { nimco: 400, fartun: 320, company: 250.5, bakara: 270, foreign: 260, fresh: 210.5 };
  for (const key of KEYS) {
    const [company_id, id] = [companyOf(key), UNIT[key]];
    const owner = key in owners ? owners[key as keyof typeof owners] : null;
    await add("unit", { id, company_id, building_id: buildingOf(key), unit_number: key, floor_number: 1, status: "OCCUPIED", ...at });
    await add("pm_rental_profiles", { id, unit_id: id, company_id, status: "OCCUPIED", service_charge_override: owner?.[1] ?? null, ...at });
    await add("pm_unit_letting_guards", { id, company_id });
    await add("core_persons", { id: PERSON[key], company_id, kind: "INDIVIDUAL", origin: "RECORDED", name: key, phone: "+252615550101", ...at });
    await add("tenant", { id: TENANT[key], company_id, person_id: PERSON[key], display_name: `Tenant of ${key}`, contact_phone: "+252615550101", is_active: true, ...at });
    await add("lease", { id: LEASE[key], company_id, unit_id: id, status: "ACTIVE", start_date: day(key === "company" ? "2026-11-01" : "2026-01-01"), end_date: day("2027-10-31"), rent_amount: rent[key], security_deposit: key === "company" ? 200 : key === "nimco" ? 300 : null, billing_period_months: 1, currency: "USD", ...at });
    await add("lease_tenant", { id: LEASE[key], company_id, lease_id: LEASE[key], tenant_id: TENANT[key], role: "PRIMARY", ...at });
    if (!owner) continue;
    await add("core_persons", { id: owner[0].id, company_id, user_id: owner[0].id, kind: "INDIVIDUAL", origin: "RECORDED", name: owner[0].name, ...at });
    await add("ownership", { id, company_id, unit_id: id, owner_id: owner[0].id, person_id: owner[0].id, start_date: day("2025-01-01"), is_active: true, occupancy_type: "RENTAL", ...at });
    await add("pm_management_mandates", { id, company_id, unit_id: id, ownership_id: id, representative_owner_user_id: owner[0].id, representative_person_id: owner[0].id, start_date: day("2025-01-01"), is_active: true, ...at });
    await add("unit_fee_settings", { id, company_id, unit_id: id, mandate_id: id, service_fee_type: "PERCENTAGE", service_fee_value: 10, ...at });
  }
  for (const [key, month, paid] of [["oct", "10", 400], ["nov", "11", 150.5], ["dec", "12", 0]] as const) {
    await add("rent_schedule", { id: PERIOD[key], company_id: C, lease_id: LEASE.nimco, period_start_date: day(`2026-${month}-01`), period_end_date: day(`2026-${month}-30`), due_date: day(`2026-${month}-05`), expected_amount: 400, paid_amount: paid, status: paid === 400 ? "PAID" : paid ? "PARTIALLY_PAID" : "OVERDUE", ...at });
  }
  await add("account", { id: CASH.bank, company_id: C, name: "Main bank", type: "BANK", balance: 0, ...at });
  await add("account", { id: CASH.mobile, company_id: C, name: "EVC wallet", type: "MOBILE_MONEY", balance: 0, ...at });
  await add("account", { id: CASH.foreign, company_id: D, name: "Other bank", type: "BANK", balance: 0, ...at });
  await add("account", { id: CASH.till, company_id: C, name: "Office till", type: "CASH", balance: 0, ...at });
  await add("account", { id: CASH.emptyBank, company_id: C, name: "Dahabshiil bank", type: "BANK", balance: 0, ...at });
  await add("account", { id: CASH.fundedBank, company_id: C, name: "Premier bank", type: "BANK", balance: 0, ...at });
  await add("payment_method", { id: METHOD, company_id: C, name: "Bank transfer", ...at });
  await add("supplier", { id: SUPPLIER.own, company_id: C, name: "Juba Repairs", ...at });
  await add("supplier", { id: SUPPLIER.foreign, company_id: D, name: "Other Repairs", ...at });
  await add("company_sms_settings", { id: C, company_id: C, username: "hamar", api_password_encrypted: (await import("@/utils/sms-credentials-crypto")).encryptSmsSecret("stand-in"), sender_id: "HAMAR", ...at });
  for (const [id, type, rate, fixed] of [[PROVIDER.water, "WATER", 1.5, null], [PROVIDER.power, "ELECTRICITY", 0.4, null], [PROVIDER.waste, "WASTE", null, 5.25]] as const) {
    await add("utility_company", { id, company_id: C, name: `Own ${type.toLowerCase()}`, type, is_own_company_utility: true, rate_per_unit: rate, fixed_amount: fixed, ...at });
  }

  const prisma = (await import("@/lib/prisma")).default;
  const { ensureChartOfAccounts } = await import("@/services/books/books.service");
  for (const [id, company_id, name] of [[CATEGORY.repairs, C, "Roof and walls"], [CATEGORY.unused, C, "Gardening"], [CATEGORY.off, C, "Old category"], [CATEGORY.foreign, D, "Roof and walls"]]) {
    await add("expense_category", { id, company_id, name, is_active: id !== CATEGORY.off, ...at });
  }
  for (const company of [C, D, E]) await ensureChartOfAccounts(prisma, company);
  // The Ledger Accounts the requests name get ids of their own.
  const rename = (id: string, where: string) => app.raw.$executeRawUnsafe(`UPDATE ledger_account SET id = '${id}' WHERE ${where}`);
  for (const [id, company, key] of [[LEDGER.capital, C, "CAPITAL"], [LEDGER.loans, C, "LOANS"], [LEDGER.office, C, "OFFICE"], [LEDGER.receivable, C, "RENT_RECEIVABLE"], [LEDGER.foreignCapital, D, "CAPITAL"], [LEDGER.foreignLoans, D, "LOANS"]]) await rename(id, `company_id = '${company}' AND system_key = '${key}'`);
  await rename(LEDGER.bank, `cash_and_bank_account_id = '${CASH.bank}'`);
  await rename(LEDGER.fundedBank, `cash_and_bank_account_id = '${CASH.fundedBank}'`);
  await rename(LEDGER.foreignBank, `cash_and_bank_account_id = '${CASH.foreign}'`);
  await add("ledger_account", { id: LEDGER.custom, company_id: C, kind: "EXPENSE", name: "Ferry costs", code: "5950", is_active: true, unique_key: "custom", ...at });
  await add("ledger_account", { id: LEDGER.off, company_id: C, kind: "ASSET", name: "Old deposits", code: "1950", is_active: false, unique_key: "off", ...at });
  await add("expense_category", { id: LEDGER.custom, company_id: C, name: "Ferry costs", ledger_account_id: LEDGER.custom, ...at });

  for (const [id, key, month, extra] of [
    [INVOICE.due, "nimco", "2026-12", {}],
    [INVOICE.part, "nimco", "2026-11", {}],
    [INVOICE.paid, "nimco", "2026-10", {}],
    [INVOICE.cancelled, "nimco", "2026-09", { status: "CANCELLED" }],
    [INVOICE.bakara, "bakara", "2026-12", {}],
    [INVOICE.foreign, "foreign", "2026-12", {}],
    [INVOICE.old, "company", "2025-12", { lease_id: null, rent_amount: 120 }],
    [INVOICE.freshOld, "fresh", "2026-05", { rent_amount: 300 }],
    [INVOICE.freshNew, "fresh", "2026-08", {}],
  ] as const) {
    const row = { rent_amount: rent[key], status: "OVERDUE", lease_id: LEASE[key] as string | null, ...extra };
    await add("invoice", {
      id, company_id: companyOf(key), invoice_number: `T-${id.slice(-4)}`, unit_id: UNIT[key], tenant_id: TENANT[key], building_id: buildingOf(key), total_amount: row.rent_amount, balance: row.rent_amount,
      invoice_date: day(`${month}-01`), due_date: day(`${month}-05`), period_start_date: day(`${month}-01`), period_end_date: day(`${month}-28`), ...row, ...at,
    });
  }
  // FARTUN's lease is billed for December too, so the automatic run finds one lease to bill.
  await add("invoice", { id: hexId(0x700a), company_id: C, invoice_number: "T-700a", lease_id: LEASE.fartun, unit_id: UNIT.fartun, tenant_id: TENANT.fartun, building_id: HODAN, rent_amount: 320, total_amount: 320, balance: 320, status: "OVERDUE", invoice_date: day("2026-12-01"), due_date: day("2026-12-05"), period_start_date: day("2026-12-01"), period_end_date: day("2026-12-31"), ...at });

  const { recordPaymentInBooks, syncInvoiceBooks } = await import("@/services/financial/rent-postings.service");
  const { postCashAndBank, withCashAndBankTransaction } = await import("@/services/financial/cash-and-bank-posting.service");
  const { createManualJournal } = await import("@/services/books/accounting.service");
  const { syncExpenseMoney } = await import("@/services/financial/expense-money.service");
  // What the Companies start with, and a Manual Journal of 60 paid for the office.
  const put = (companyId: string, date: string, memo: string, debit: string, credit: string, amount: number) =>
    withCashAndBankTransaction((tx) => createManualJournal(tx, companyId, { date, memo, lines: [{ ledgerAccountId: debit, debit: amount }, { ledgerAccountId: credit, credit: amount }] }, ADMIN.id));
  await put(C, "2026-01-02", "Put in by the partners", LEDGER.bank, LEDGER.capital, 1000);
  made.foreignJournal = (await put(D, "2026-01-02", "Put in by the partners", LEDGER.foreignBank, LEDGER.foreignCapital, 500)).id;
  made.journal = (await put(C, "2026-11-15", "Office chairs", LEDGER.office, LEDGER.bank, 60)).id;
  // Its posting key ends in a random uuid, which a recorded answer cannot hold.
  await app.raw.$executeRawUnsafe(`UPDATE journal_entry SET posting_key = '${C}:MANUAL:office-chairs' WHERE id = '${made.journal}'`);

  await prisma.$transaction(async (tx) => {
    for (const id of [INVOICE.due, INVOICE.part, INVOICE.paid, INVOICE.bakara, hexId(0x700a)]) await syncInvoiceBooks(tx, { companyId: C, invoiceId: id });
    await syncInvoiceBooks(tx, { companyId: D, invoiceId: INVOICE.foreign });
  });
  for (const [id, invoiceId, amount, month] of [[hexId(0x7101), INVOICE.paid, 400, "2026-10"], [hexId(0x7102), INVOICE.part, 150.5, "2026-11"]] as const) {
    await prisma.$transaction(async (tx) => {
      const payment = await tx.financialPayment.create({
        data: { id, companyId: C, invoiceId, tenantId: TENANT.nimco, unitId: UNIT.nimco, leaseId: LEASE.nimco, amount, billedAmount: amount, allocatedRent: amount, receiptNumber: `T-${id.slice(-4)}`, paymentMonth: month, paidAt: day(`${month}-05`), accountId: CASH.bank, paymentMethodId: METHOD },
      });
      await postCashAndBank(tx, { companyId: C, entries: [{ accountId: CASH.bank, type: "CREDIT", amount }], referenceType: "PAYMENT", referenceId: id });
      await recordPaymentInBooks(tx, { companyId: C, payment, allocation: { RENT: amount, SECURITY_DEPOSIT: 0, WATER: 0, ELECTRICITY: 0, WASTE: 0 } });
    });
  }

  for (const [id, companyId, title, amount, buildingId, unitId, date] of [
    [EXPENSE.charged, C, "Roof repair", 80, HODAN, UNIT.nimco, "2026-11-20"],
    [EXPENSE.plain, C, "Gate paint", 45.5, HODAN, null, "2026-11-21"],
    [EXPENSE.cancelled, C, "Typed twice", 12, HODAN, null, "2026-11-22"],
    [EXPENSE.bakara, C, "Stairs light", 30, BAKARA, null, "2026-11-23"],
    [EXPENSE.foreign, D, "Roof repair", 22, D_BUILDING, null, "2026-11-20"],
  ] as const) {
    await withCashAndBankTransaction(async (tx) => {
      const row = await tx.expense.create({ data: { id, companyId, title, amount, buildingId, unitId, isOwnerChargeable: !!unitId, expenseDate: day(date), categoryId: companyId === D ? CATEGORY.foreign : CATEGORY.repairs, accountId: companyId === D ? CASH.foreign : CASH.bank } });
      await syncExpenseMoney(tx, { companyId, expenseId: id, before: null, after: row });
      if (id !== EXPENSE.cancelled) return;
      await tx.expense.update({ where: { id }, data: { cancelledAt: day("2026-11-23"), cancelReason: "Typed twice" } });
      await syncExpenseMoney(tx, { companyId, expenseId: id, before: row, after: null, reason: "Typed twice" });
    });
  }
  made.expenseEntry = (await prisma.journalEntry.findFirstOrThrow({ where: { companyId: C, sourceType: "EXPENSE", sourceId: EXPENSE.plain } })).id;

  const ownerInvoices = await import("@/services/owner-invoice/owner-invoice.service");
  const charge = async (owner: Actor, unitId: string, month: string, rate: number) =>
    (await ownerInvoices.createOwnerInvoice({ companyId: owner.companyId!, ownerId: owner.id, month, invoiceDate: day(`${month}-01`), lines: [{ unitId, rate }], scope: null })).id;
  made.ownerInvoiceCancelled = await charge(NIMCO, UNIT.nimco, "2026-10", 35.5);
  await ownerInvoices.cancelOwnerInvoice({ companyId: C, invoiceId: made.ownerInvoiceCancelled, reason: "Wrong month", scope: null });
  made.ownerInvoice = await charge(NIMCO, UNIT.nimco, "2026-11", 45);
  made.ownerInvoicePart = await charge(FARTUN, UNIT.fartun, "2026-11", 24.25);
  await ownerInvoices.recordOwnerInvoicePayment({ companyId: C, invoiceId: made.ownerInvoicePart, amount: 10, source: "ACCOUNT", accountId: CASH.bank, paymentMethodId: METHOD, paidAt: day("2026-11-10"), scope: null });
  made.ownerInvoiceBakara = await charge(LUUL, UNIT.bakara, "2026-11", 27.5);
  made.ownerInvoiceForeign = await charge(D_OWNER, UNIT.foreign, "2026-11", 21);

  // C's Opening Balances are confirmed: the 120 a tenant owed before the books started.
  const opening = await import("@/services/books/opening-balances.service");
  await withCashAndBankTransaction((tx) => opening.confirmOpeningBalances(tx, C, {}, { createdById: ADMIN.id }));
}

// ------------------------------------------------------------------ the requests

const REASON = { reason: "Typed twice by mistake" };
const NOT_DELETED = (number: string) => `Invoices can't be deleted. Cancel ${number} instead (cancel its payments first): it stays listed as Cancelled.`;
const FOREIGN_ADMIN = "another Company's admin";
const FOREIGN_MANAGER = "another Company's manager";
const OTHER_BUILDING = "a manager of another Building";
const NO_PM_ADMIN = "the admin of a Company whose Property Management is suspended";
const NO_PM_MANAGER = "the manager of a Company whose Property Management is suspended";
/** The module gate's own answer (403 MODULE_DISABLED), before any handler. */
const MODULE_DISABLED = { status: 403, error: "This needs the Property Management module." };
const foreignSays = (error: string, status = 404) => ({ [FOREIGN_ADMIN]: [status, error], [FOREIGN_MANAGER]: [status, error] }) as Record<string, [number, string]>;
/** The request names no record: each Company's staff make one of their own with it. */
const OWN_RECORD = { [FOREIGN_ADMIN]: null, [FOREIGN_MANAGER]: null, [OTHER_BUILDING]: null };

const ROOF = { title: "Pump for the roof tank", amount: 120.75, categoryId: CATEGORY.repairs, branchId: HODAN, accountId: CASH.bank, expenseDate: "2026-12-08", supplierId: SUPPLIER.own, description: "Two days of work" };
const JOURNAL = { date: "2026-12-05", memo: "Loan paid into the bank", lines: [{ ledgerAccountId: LEDGER.bank, debit: 350.25 }, { ledgerAccountId: LEDGER.loans, credit: 300 }, { ledgerAccountId: LEDGER.capital, credit: 50.25, memo: "From the partners" }] };
const AUGUST = { tenantId: TENANT.nimco, unitId: UNIT.nimco, leaseId: LEASE.nimco, rentAmount: 400, dueDate: "2026-08-05", periodStartDate: "2026-08-01", periodEndDate: "2026-08-31", notes: "Missed in August" };

/** A Manual Journal of two lines: the account debited and the account credited. */
const journal = (debit: [string, number], credit: [string, number]) => ({ ...JOURNAL, lines: [{ ledgerAccountId: debit[0], debit: debit[1] }, { ledgerAccountId: credit[0], credit: credit[1] }] });
const DECEMBER_RUN = { periodStart: "2026-12-01", periodEnd: "2026-12-31", selections: [{ leaseId: LEASE.company, includeSecurityDeposit: true, includeBackRent: true, utilities: [{ type: "WASTE" }] }] };
const OWNER_DECEMBER = { ownerId: NIMCO.id, month: "2026-12", invoiceDate: "2026-12-02", dueDate: "2026-12-20", lines: [{ unitId: UNIT.nimco, rate: 62.75 }] };
const ownerLine = (unitId: string, rate: number) => ({ ...OWNER_DECEMBER, lines: [{ unitId, rate }] });
/** An Invoice's first day, last day and due day. */
const dates = (i: Record<string, unknown>) => [i.period_start_date, i.period_end_date, i.due_date].map((d) => String(d).slice(0, 10));

// 5910 is the Ledger Account of the category the expenses are in.
const cases: SaveRouteCase[] = [
  {
    route: "POST /expenses",
    body: ROOF,
    status: 201,
    money: true,
    audit: [],
    writes: { expense: "+1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays("Invalid or inactive expense category", 400),
    async saved({ changes, app }) {
      const [expense] = changes.expense.added;
      expect(expense).toMatchObject({ company_id: C, title: ROOF.title, description: ROOF.description, amount: 120.75, building_id: HODAN, unit_id: null, category_id: CATEGORY.repairs, account_id: CASH.bank, supplier_id: SUPPLIER.own, is_owner_chargeable: false, expense_date: "2026-12-08T00:00:00", cancelled_at: null });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 120.75, reference_id: expense.id });
      expect(changes.journal_entry.added[0]).toMatchObject({ company_id: C, date: "2026-12-08T00:00:00", source_id: expense.id });
      expect(await booked(app, changes)).toEqual({ EXPENSE: ["5910 120.75", "Cash & Bank -120.75"] });
    },
    refuses: [
      { why: "no title", body: { ...ROOF, title: " " }, status: 400, error: "Expense title is required" },
      { why: "a negative amount", body: { ...ROOF, amount: -5 }, status: 400, error: "Valid amount is required" },
      { why: "no amount", body: { ...ROOF, amount: undefined }, status: 400, error: "Valid amount is required" },
      { why: "no date", body: { ...ROOF, expenseDate: undefined }, status: 400, error: "Expense date is required" },
      { why: "a date to come", body: { ...ROOF, expenseDate: "2026-12-12" }, status: 400, error: "Expense date cannot be in the future" },
      { why: "a day before the books start", body: { ...ROOF, expenseDate: "2025-12-31" }, status: 400, error: "The expense date is dated before the Books Start Date (2026-01-01). Money before that date is part of the Opening Balances and cannot be recorded or changed." },
      { why: "no category", body: { ...ROOF, categoryId: undefined }, status: 400, error: "Expense category is required" },
      { why: "a category not in use", body: { ...ROOF, categoryId: CATEGORY.off }, status: 400, error: "Invalid or inactive expense category" },
      { why: "another Company's category", body: { ...ROOF, categoryId: CATEGORY.foreign }, status: 400, error: "Invalid or inactive expense category" },
      { why: "no account", body: { ...ROOF, accountId: undefined }, status: 400, error: "Choose the Cash & Bank Account the expense was paid from" },
      { why: "another Company's account", body: { ...ROOF, accountId: CASH.foreign }, status: 400, error: "Invalid or inactive Cash & Bank Account" },
      { why: "more than a cash account holds", body: { ...ROOF, accountId: CASH.till }, status: 400, error: "Insufficient balance in Office till: a cash account cannot pay more than it holds (it holds 0.00, this expense needs 120.75)" },
      { why: "more than a mobile money account holds", body: { ...ROOF, accountId: CASH.mobile }, status: 400, error: "Insufficient balance in EVC wallet: a mobile money account cannot pay more than it holds (it holds 0.00, this expense needs 120.75)" },
      { why: "another Company's Building", body: { ...ROOF, branchId: D_BUILDING }, status: 400, error: "Branch not found for this company" },
      { why: "another Company's Unit", body: { ...ROOF, branchId: undefined, unitId: UNIT.foreign }, status: 400, error: "Unit not found" },
      { why: "another Company's supplier", body: { ...ROOF, supplierId: SUPPLIER.foreign }, status: 400, error: "Supplier not found" },
      { why: "a Unit of another Building", body: { ...ROOF, unitId: UNIT.bakara }, status: 400, error: "Unit is not in the selected building" },
      { why: "an Owner to charge, and no Unit", body: { ...ROOF, isOwnerChargeable: true }, status: 400, error: "Select a unit to charge the owner" },
      { why: "an Owner to charge, and a Unit without one", body: { ...ROOF, unitId: UNIT.company, isOwnerChargeable: true }, status: 400, error: "This unit has no owner to charge" },
      { why: "a Building of another manager", body: { ...ROOF, branchId: BAKARA }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  },
  {
    route: "PUT /expenses/:expenseId",
    params: { expenseId: EXPENSE.charged },
    body: { amount: 95.25 },
    status: 200,
    money: true,
    audit: [],
    writes: { expense: "~1", account: "~1", account_transaction: "+1", owner_ledger_transaction: "+1 ~1", journal_entry: "+2 ~1", journal_line: "+4" },
    async saved({ changes, app }) {
      expect(changes.expense.changed[0].after).toMatchObject({ id: EXPENSE.charged, amount: 95.25, account_id: CASH.bank, unit_id: UNIT.nimco, is_owner_chargeable: true });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 15.25 });
      expect(changes.owner_ledger_transaction.changed[0].after).toMatchObject({ owner_id: NIMCO.id, type: "OWNER_CHARGE", amount: 80, is_deleted: true });
      expect(changes.owner_ledger_transaction.added[0]).toMatchObject({ owner_id: NIMCO.id, unit_id: UNIT.nimco, type: "OWNER_CHARGE", amount: 95.25, is_deleted: false });
      expect(await booked(app, changes)).toEqual({ EXPENSE: ["Cash & Bank -95.25", "OWNER_FUNDS_PAYABLE 95.25"], "EXPENSE 2": ["Cash & Bank 80", "OWNER_FUNDS_PAYABLE -80"] });
    },
    refuses: [
      { why: "a negative amount", body: { amount: -1 }, status: 400, error: "Valid amount is required" },
      { why: "an empty title", body: { title: "" }, status: 400, error: "Title cannot be empty" },
      { why: "a date to come", body: { expenseDate: "2026-12-12" }, status: 400, error: "Expense date cannot be in the future" },
      { why: "a day before the books start", body: { expenseDate: "2025-12-31" }, status: 400, error: "The expense date is dated before the Books Start Date (2026-01-01). Money before that date is part of the Opening Balances and cannot be recorded or changed." },
      { why: "no account any more", body: { accountId: null }, status: 400, error: "Choose the Cash & Bank Account the expense was paid from" },
      { why: "another Company's account", body: { accountId: CASH.foreign }, status: 400, error: "Invalid or inactive Cash & Bank Account" },
      { why: "a move to a cash account that cannot pay it", body: { accountId: CASH.till }, status: 400, error: "Insufficient balance in Office till: a cash account cannot pay more than it holds (it holds 0.00, this expense needs 80.00)" },
      { why: "a move to a mobile money account that cannot pay it", body: { accountId: CASH.mobile }, status: 400, error: "Insufficient balance in EVC wallet: a mobile money account cannot pay more than it holds (it holds 0.00, this expense needs 80.00)" },
      { why: "another Company's category", body: { categoryId: CATEGORY.foreign }, status: 400, error: "Invalid or inactive expense category" },
      { why: "another Company's Building", body: { branchId: D_BUILDING }, status: 400, error: "Branch not found for this company" },
      { why: "another Company's supplier", body: { supplierId: SUPPLIER.foreign }, status: 400, error: "Supplier not found" },
      { why: "a Unit without an Owner to charge", body: { unitId: UNIT.company }, status: 400, error: "This unit has no owner to charge" },
      { why: "a cancelled expense", params: { expenseId: EXPENSE.cancelled }, status: 409, error: "A cancelled expense cannot be changed" },
      { why: "another Company's expense", params: { expenseId: EXPENSE.foreign }, status: 404, error: "Expense not found" },
      { why: "an expense of another Building", params: { expenseId: EXPENSE.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
      { why: "a move to another manager's Building", body: { branchId: BAKARA }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  },
  ...(["POST /expenses/:expenseId/cancel", "DELETE /expenses/:expenseId"] as const).map((route): SaveRouteCase => ({
    route,
    params: { expenseId: EXPENSE.charged },
    body: REASON,
    status: 200,
    money: true,
    audit: [],
    writes: { expense: "~1", account: "~1", account_transaction: "+1", owner_ledger_transaction: "~1", journal_entry: "+1 ~1", journal_line: "+2" },
    async saved({ changes, app, actor }) {
      expect(changes.expense.changed[0].after).toMatchObject({ id: EXPENSE.charged, amount: 80, cancel_reason: REASON.reason, cancelled_by_id: actor!.id });
      expect(changes.expense.changed[0].after.cancelled_at).not.toBeNull();
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "CREDIT", amount: 80 });
      expect(changes.owner_ledger_transaction.changed[0].after).toMatchObject({ owner_id: NIMCO.id, type: "OWNER_CHARGE", amount: 80, is_deleted: true });
      expect(await booked(app, changes)).toEqual({ EXPENSE: ["Cash & Bank 80", "OWNER_FUNDS_PAYABLE -80"] });
    },
    refuses: [
      { why: "no reason", body: {}, status: 400, error: "Give a reason for cancelling this expense" },
      { why: "a cancelled expense", params: { expenseId: EXPENSE.cancelled }, status: 409, error: "This expense is already cancelled" },
      { why: "another Company's expense", params: { expenseId: EXPENSE.foreign }, status: 404, error: "Expense not found" },
      { why: "an expense of another Building", params: { expenseId: EXPENSE.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  })),
  {
    route: "DELETE /expenses/:expenseId/permanent",
    mounts: ["admin"], // a manager is refused it: `also`, below
    params: { expenseId: EXPENSE.cancelled },
    status: 200,
    audit: [],
    writes: { expense: "-1" }, // what it moved and what moved back stay in the books
    saved: ({ changes }) => expect(changes.expense.removed[0]).toMatchObject({ id: EXPENSE.cancelled }),
    refuses: [
      { why: "an expense in the books", params: { expenseId: EXPENSE.plain }, status: 409, error: "This expense is in the books. Cancel it first (its money goes back to its Cash & Bank Account), then delete it." },
      { why: "another Company's expense", params: { expenseId: EXPENSE.foreign }, status: 404, error: "Expense not found" },
    ],
  },
  {
    route: "POST /expenses/categories",
    body: { name: " Painting ", description: "Walls and gates" },
    status: 201,
    audit: [],
    writes: { expense_category: "+1", ledger_account: "+1" },
    strangers: OWN_RECORD,
    saved({ changes }) {
      const [account] = changes.ledger_account.added;
      expect(account).toMatchObject({ company_id: C, kind: "EXPENSE", name: "Painting", is_active: true, is_built_in: false });
      expect(changes.expense_category.added[0]).toMatchObject({ company_id: C, name: "Painting", description: "Walls and gates", ledger_account_id: account.id, is_active: true, is_deleted: false });
    },
    refuses: [
      { why: "no name", body: { name: " " }, status: 400, error: "Category name is required" },
      { why: "a name in use", body: { name: "Gardening" }, status: 400, error: "A category with this name already exists for your company" },
      { why: "another Company's Ledger Account", body: { name: "Painting", ledgerAccountId: LEDGER.foreignLoans }, status: 400, error: "Choose an active expense Ledger Account" },
      { why: "a Ledger Account that is not for expenses", body: { name: "Painting", ledgerAccountId: LEDGER.loans }, status: 400, error: "Choose an active expense Ledger Account" },
    ],
  },
  {
    route: "PUT /expenses/categories/:categoryId",
    params: { categoryId: CATEGORY.unused },
    body: { name: "Garden and trees", description: "Once a month", isActive: false },
    status: 200,
    audit: [],
    writes: { expense_category: "~1" },
    strangers: { ...foreignSays("Expense category not found"), [OTHER_BUILDING]: null },
    saved: ({ changes }) => expect(changes.expense_category.changed[0].after).toMatchObject({ id: CATEGORY.unused, company_id: C, name: "Garden and trees", description: "Once a month", is_active: false, is_deleted: false }),
    refuses: [
      { why: "an empty name", body: { name: " " }, status: 400, error: "Category name cannot be empty" },
      { why: "a name in use", body: { name: "Roof and walls" }, status: 400, error: "A category with this name already exists for your company" },
      { why: "another Company's category", params: { categoryId: CATEGORY.foreign }, status: 404, error: "Expense category not found" },
    ],
  },
  {
    route: "DELETE /expenses/categories/:categoryId",
    params: { categoryId: CATEGORY.unused },
    status: 200,
    audit: [],
    writes: { expense_category: "~1" },
    strangers: { ...foreignSays("Expense category not found"), [OTHER_BUILDING]: null },
    saved: ({ changes }) => expect(changes.expense_category.changed[0].after).toMatchObject({ id: CATEGORY.unused, is_deleted: true, is_active: false }),
    refuses: [
      { why: "a category with expenses", params: { categoryId: CATEGORY.repairs }, status: 400, error: "Cannot delete category that has expenses. Remove or reassign expenses first." },
      { why: "another Company's category", params: { categoryId: CATEGORY.foreign }, status: 404, error: "Expense category not found" },
    ],
  },
  // ------------------------------------------------------------------ the books
  {
    route: "POST /accounting/ledger-accounts",
    mounts: ["admin"],
    body: { name: "Boat  hire", kind: "EXPENSE" },
    status: 201,
    audit: [],
    writes: { ledger_account: "+1", expense_category: "+1" }, // an expense account is offered as a category
    strangers: OWN_RECORD,
    saved({ changes }) {
      const [account] = changes.ledger_account.added;
      expect(account).toMatchObject({ company_id: C, kind: "EXPENSE", name: "Boat hire", code: "5960", is_built_in: false, is_active: true });
      expect(changes.expense_category.added[0]).toMatchObject({ company_id: C, name: "Boat hire", ledger_account_id: account.id });
    },
    refuses: [
      { why: "no name", body: { kind: "ASSET" }, status: 400, error: "Ledger Account name is required" },
      { why: "a kind that is not one", body: { name: "Boat hire", kind: "BOAT" }, status: 400, error: "Choose the kind: asset, liability, equity, revenue or expense" },
      { why: "a name in use", body: { name: "ferry costs", kind: "ASSET" }, status: 400, error: "There is already a Ledger Account called “ferry costs”" },
    ],
  },
  {
    route: "PATCH /accounting/ledger-accounts/:ledgerAccountId",
    mounts: ["admin"],
    params: { ledgerAccountId: LEDGER.custom },
    body: { name: "Ferries and boats", isActive: false },
    status: 200,
    audit: [],
    writes: { ledger_account: "~1", expense_category: "~1" },
    strangers: foreignSays("Ledger Account not found"),
    saved({ changes }) {
      expect(changes.ledger_account.changed[0].after).toMatchObject({ id: LEDGER.custom, name: "Ferries and boats", is_active: false });
      expect(changes.expense_category.changed[0].after).toMatchObject({ ledger_account_id: LEDGER.custom, is_active: false });
    },
    refuses: [
      { why: "an empty name", body: { name: "" }, status: 400, error: "Ledger Account name is required" },
      { why: "a name in use", body: { name: "Loans" }, status: 400, error: "There is already a Ledger Account called “Loans”" },
      { why: "a built-in account to switch off", params: { ledgerAccountId: LEDGER.loans }, body: { isActive: false }, status: 400, error: "Built-in Ledger Accounts cannot be deactivated" },
      { why: "a Cash & Bank account to rename", params: { ledgerAccountId: LEDGER.bank }, status: 400, error: "Rename the Cash & Bank Account itself; its Ledger Account follows" },
      { why: "another Company's account", params: { ledgerAccountId: LEDGER.foreignLoans }, status: 404, error: "Ledger Account not found" },
    ],
  },
  {
    route: "PUT /accounting/ledger-accounts/:ledgerAccountId/opening",
    mounts: ["admin"],
    params: { ledgerAccountId: LEDGER.loans },
    body: { amount: 500.4 },
    status: 200,
    money: true,
    audit: [],
    writes: { journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays("Ledger Account not found"),
    async saved({ changes, app }) {
      expect(changes.journal_entry.added[0]).toMatchObject({ company_id: C, source_id: LEDGER.loans, created_by_id: ADMIN.id });
      expect(await booked(app, changes)).toEqual({ ACCOUNT_OPENING: ["LOANS -500.4", "OPENING_BALANCES 500.4"] });
    },
    refuses: [
      { why: "words for an amount", body: { amount: "a lot" }, status: 400, error: "The opening balance must be a number" },
      { why: "a Cash & Bank account", params: { ledgerAccountId: LEDGER.bank }, status: 400, error: /^A Cash & Bank Account's opening balance is set on the account itself/ },
      { why: "an expense account", params: { ledgerAccountId: LEDGER.office }, status: 400, error: /^Income and expense accounts start each period at zero/ },
      { why: "an account filled from the records", params: { ledgerAccountId: LEDGER.receivable }, status: 400, error: /^This account is filled from your records/ },
      { why: "another Company's account", params: { ledgerAccountId: LEDGER.foreignLoans }, status: 404, error: "Ledger Account not found" },
    ],
  },
  {
    route: "POST /accounting/manual-journals",
    mounts: ["admin"],
    body: JOURNAL,
    status: 201,
    money: true,
    audit: [],
    writes: { journal_entry: "+1", journal_line: "+3", books_settings: "~1", account: "~1", account_transaction: "+1" },
    strangers: foreignSays("Ledger Account not found"),
    async saved({ changes, app }) {
      expect(changes.journal_entry.added[0]).toMatchObject({ company_id: C, is_manual: true, number: 3, memo: JOURNAL.memo, total_amount: 350.25, date: "2026-12-05T00:00:00", created_by_id: ADMIN.id });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "CREDIT", amount: 350.25 });
      expect(await booked(app, changes)).toEqual({ MANUAL: ["CAPITAL -50.25", "Cash & Bank 350.25", "LOANS -300"] });
    },
    refuses: [
      { why: "sides that do not balance", body: journal([LEDGER.bank, 350.25], [LEDGER.loans, 350]), status: 400, error: "The Journal Entry does not balance: debits 350.25, credits 350.00" },
      { why: "a negative amount", body: journal([LEDGER.bank, -5], [LEDGER.loans, -5]), status: 400, error: "Journal Entry amounts cannot be negative" },
      { why: "amounts of nothing", body: journal([LEDGER.bank, 0], [LEDGER.loans, 0]), status: 400, error: "A Journal Entry needs at least two lines with an amount" },
      { why: "no memo", body: { ...JOURNAL, memo: "" }, status: 400, error: "A Manual Journal needs a memo saying what it records" },
      { why: "no date", body: { ...JOURNAL, date: undefined }, status: 400, error: "A Manual Journal needs a date (YYYY-MM-DD)" },
      { why: "a date to come", body: { ...JOURNAL, date: "2026-12-12" }, status: 400, error: "A Manual Journal cannot be dated in the future" },
      { why: "a day before the books start", body: { ...JOURNAL, date: "2025-12-31" }, status: 400, error: /Books Start Date/ },
      { why: "more than the bank holds", body: journal([LEDGER.loans, 5000], [LEDGER.bank, 5000]), status: 400, error: "Insufficient balance in Main bank" },
      { why: "an account that is switched off", body: journal([LEDGER.off, 5], [LEDGER.loans, 5]), status: 400, error: "“Old deposits” is deactivated" },
      { why: "another Company's account", body: journal([LEDGER.bank, 5], [LEDGER.foreignLoans, 5]), status: 404, error: "Ledger Account not found" },
    ],
  },
  {
    route: "POST /accounting/manual-journals/:entryId/reverse",
    mounts: ["admin"],
    params: madeId("entryId", "journal"),
    body: REASON,
    status: 200,
    money: true,
    audit: [],
    writes: { journal_entry: "+1 ~1", journal_line: "+2", account: "~1", account_transaction: "+1" },
    strangers: foreignSays("Manual Journal not found"),
    async saved({ changes, app }) {
      const [reversal] = changes.journal_entry.added;
      expect(reversal).toMatchObject({ company_id: C, reversal_of_id: made.journal, total_amount: 60, reason: REASON.reason });
      expect(changes.journal_entry.changed[0].after).toMatchObject({ id: made.journal, reversed_by_id: reversal.id });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "CREDIT", amount: 60 });
      expect(await booked(app, changes)).toEqual({ MANUAL: ["Cash & Bank 60", "OFFICE -60"] });
    },
    refuses: [
      { why: "no reason", body: {}, status: 400, error: "Give a reason for the Reversal" },
      { why: "an entry an expense made", params: madeId("entryId", "expenseEntry"), status: 404, error: "Manual Journal not found" },
      { why: "another Company's journal", params: madeId("entryId", "foreignJournal"), status: 404, error: "Manual Journal not found" },
    ],
  },
  {
    route: "POST /accounting/opening-balances/confirm",
    mounts: ["admin"],
    actor: E_ADMIN,
    body: { amounts: { RENT_RECEIVABLE: 280.5 }, memo: "Checked with the tenant" }, // the records say 300
    status: 201,
    money: true,
    audit: [],
    writes: { journal_entry: "+1", journal_line: "+2" },
    strangers: OWN_RECORD,
    async saved({ changes, app, answer }) {
      const [entry] = changes.journal_entry.added;
      expect(entry).toMatchObject({ id: answer.body?.data.entryId, company_id: E, total_amount: 280.5, created_by_id: E_ADMIN.id });
      expect(await booked(app, changes)).toEqual({ OPENING_BALANCES: ["OPENING_BALANCES -280.5", "RENT_RECEIVABLE 280.5"] });
    },
    refuses: [
      { why: "a line that does not exist", body: { amounts: { BOATS: 5 } }, status: 400, error: "Unknown Opening Balance line “BOATS”" },
      { why: "words for an amount", body: { amounts: { RENT_RECEIVABLE: "a lot" } }, status: 400, error: "The amount for “Tenant Receivable” must be a number" },
      { why: "nothing owed and nothing held", body: { amounts: { RENT_RECEIVABLE: 0 } }, status: 400, error: "Every Opening Balance is zero: there is nothing to post" },
    ],
  },
  {
    route: "POST /accounting/opening-balances/reopen",
    mounts: ["admin"],
    body: REASON,
    status: 200,
    money: true,
    audit: [],
    writes: { journal_entry: "+1 ~1", journal_line: "+2" },
    strangers: { [FOREIGN_ADMIN]: [400, "The Opening Balances are not confirmed"] },
    async saved({ changes, app }) {
      expect(changes.journal_entry.added[0]).toMatchObject({ company_id: C, reason: REASON.reason, reversal_of_id: changes.journal_entry.changed[0].after.id });
      expect(await booked(app, changes)).toEqual({ OPENING_BALANCES: ["OPENING_BALANCES 120", "RENT_RECEIVABLE -120"] });
    },
    refuses: [{ why: "no reason", body: {}, status: 400, error: "Give a reason for re-opening the Opening Balances" }],
  },
  {
    route: "PUT /accounting/settings",
    mounts: ["admin"],
    actor: E_ADMIN,
    body: { booksStartDate: "2026-05-01" }, // both Invoices of E are now dated after the start
    status: 200,
    money: true,
    audit: [],
    writes: { books_settings: "~1", journal_entry: "+2", journal_line: "+4" },
    strangers: { [NO_PM_ADMIN]: null, [FOREIGN_ADMIN]: [400, "The Books Start Date is locked: Journal Entries have already been posted"] },
    async saved({ changes, app }) {
      expect(changes.books_settings.changed[0].after).toMatchObject({ company_id: E, books_start_date: "2026-05-01T00:00:00" });
      expect(await booked(app, changes)).toEqual({ INVOICE: ["RENT_INCOME -210.5", "RENT_RECEIVABLE 210.5"], "INVOICE 2": ["RENT_INCOME -300", "RENT_RECEIVABLE 300"] });
    },
    refuses: [
      { why: "no date", body: {}, status: 400, error: "Books Start Date must be a date (YYYY-MM-DD)" },
      { why: "a day that does not exist", body: { booksStartDate: "2026-02-30" }, status: 400, error: "Books Start Date must be a real date" },
      { why: "a day to come", body: { booksStartDate: "2026-12-12" }, status: 400, error: "Books Start Date cannot be in the future" },
    ],
  },
  {
    route: "POST /accounting/system-start/change",
    mounts: ["admin"],
    body: { date: "2025-12-01", ...REASON },
    status: 200,
    money: true,
    audit: [],
    // The Opening Balances are opened again, and the Invoice they came from is booked on its own day.
    writes: { books_settings: "~1", journal_entry: "+2 ~1", journal_line: "+4" },
    strangers: OWN_RECORD,
    async saved({ changes, app }) {
      expect(changes.books_settings.changed[0].after).toMatchObject({ company_id: C, books_start_date: "2025-12-01T00:00:00" });
      expect(await booked(app, changes)).toEqual({ INVOICE: ["RENT_INCOME -120", "RENT_RECEIVABLE 120"], OPENING_BALANCES: ["OPENING_BALANCES 120", "RENT_RECEIVABLE -120"] });
    },
    refuses: [
      { why: "no reason", body: { date: "2025-12-01" }, status: 400, error: "Give a reason for changing the System Start Date" },
      { why: "the day it is already", body: { date: "2026-01-01", ...REASON }, status: 400, error: "That is already the System Start Date" },
      { why: "a day to come", body: { date: "2026-12-12", ...REASON }, status: 400, error: "Books Start Date cannot be in the future" },
      { why: "a day after a Manual Journal", body: { date: "2026-02-01", ...REASON }, status: 400, error: "1 Manual Journal(s) are dated before 2026-02-01 (MJ-0001). Reverse them first, then change the date." },
    ],
  },
  {
    route: "POST /accounting/catch-up",
    mounts: ["admin"],
    actor: E_ADMIN,
    status: 200,
    money: true,
    audit: [],
    writes: { journal_entry: "+1", journal_line: "+2" }, // the Invoice dated after the start; the other is for the Opening Balances
    strangers: OWN_RECORD,
    async saved({ changes, app, answer }) {
      expect(answer.body?.data.posted).toMatchObject({ total: 1, counts: { INVOICE: 1 }, failed: [], remaining: 0 });
      expect(changes.journal_entry.added[0]).toMatchObject({ company_id: E, source_id: INVOICE.freshNew, date: "2026-08-01T00:00:00" });
      expect(await booked(app, changes)).toEqual({ INVOICE: ["RENT_INCOME -210.5", "RENT_RECEIVABLE 210.5"] });
    },
    refuses: [],
  },
  // ------------------------------------------------------------------ Invoices
  {
    route: "POST /financial/invoices",
    // Rent 400, the whole deposit of 300, water 10 x 1.50, power 50 x 0.40 and waste 5.25.
    body: { ...AUGUST, includeSecurityDeposit: true, utilities: [{ type: "WATER", currentReading: 10 }, { type: "ELECTRICITY", currentReading: 50 }, { type: "WASTE" }] },
    status: 201,
    money: true,
    audit: [],
    writes: { invoice: "+1", utility_charge: "+3", document_number_counter: "~1", journal_entry: "+1", journal_line: "+4" },
    strangers: foreignSays("Tenant not found", 400),
    async saved({ changes, app, actor }) {
      const [invoice] = changes.invoice.added;
      expect(invoice).toMatchObject({
        company_id: C, invoice_number: "INV-26-000001", tenant_id: TENANT.nimco, unit_id: UNIT.nimco, lease_id: LEASE.nimco, building_id: HODAN,
        rent_amount: 400, security_deposit_amount: 300, includes_security_deposit: true, water_amount: 15, electricity_amount: 20, waste_amount: 5.25, is_utility_only: false, total_amount: 740.25, paid_amount: 0, balance: 740.25,
        due_date: "2026-08-05T00:00:00", period_start_date: "2026-08-01T00:00:00", period_end_date: "2026-08-31T00:00:00", notes: AUGUST.notes,
      });
      expect(changes.document_number_counter.changed[0].after).toMatchObject({ company_id: C, kind: "INVOICE", last_number: 1 });
      expect(Object.fromEntries(changes.utility_charge.added.map((u) => (expect(u).toMatchObject({ invoice_id: invoice.id, lease_id: LEASE.nimco, created_by_id: actor!.id }), [u.type, [u.units_used, u.amount]])))).toEqual({ WATER: [10, 15], ELECTRICITY: [50, 20], WASTE: [null, 5.25] });
      expect(await booked(app, changes)).toEqual({ INVOICE: ["RENT_RECEIVABLE 740.25", "SECURITY_DEPOSITS_HELD -300", "UNCOLLECTED_OWNER_RENT -400", "UTILITY_INCOME -40.25"] });
    },
    refuses: [
      { why: "a rent of nothing", body: { ...AUGUST, rentAmount: 0 }, status: 400, error: '{"rentAmount":["Rent amount must be greater than 0 when including rent"]}' },
      { why: "a negative rent", body: { ...AUGUST, rentAmount: -400 }, status: 400, error: /^\{"rentAmount":\["Too small: expected number to be >=0"/ },
      { why: "nothing to bill", body: { ...AUGUST, includeRent: false }, status: 400, error: '{"includeRent":["Choose at least one charge: rent, security deposit, water, electricity or waste"]}' },
      { why: "no due day", body: { ...AUGUST, dueDate: undefined }, status: 400, error: /^\{"dueDate":/ },
      { why: "one service twice", body: { ...AUGUST, utilities: [{ type: "WASTE" }, { type: "WASTE" }] }, status: 400, error: '{"utilities":["Each service can appear only once on an invoice"]}' },
      { why: "a deposit, and no lease", body: { ...AUGUST, leaseId: undefined, includeSecurityDeposit: true }, status: 400, error: "A lease is required to invoice a security deposit" },
      { why: "a deposit the lease does not have", body: { ...AUGUST, tenantId: TENANT.fartun, unitId: UNIT.fartun, leaseId: LEASE.fartun, includeSecurityDeposit: true }, status: 400, error: "This lease has no security deposit to invoice" },
      { why: "a month billed already", body: { ...AUGUST, periodStartDate: "2026-12-01", periodEndDate: "2026-12-31" }, status: 409, error: "An invoice for this billing period already exists (T-7001)." },
      { why: "another Company's tenant", body: { ...AUGUST, tenantId: TENANT.foreign }, status: 400, error: "Tenant not found" },
      { why: "another Company's Unit", body: { ...AUGUST, unitId: UNIT.foreign }, status: 400, error: "Unit not found" },
      { why: "another Company's lease", body: { ...AUGUST, leaseId: LEASE.foreign }, status: 400, error: "Lease not found" },
      { why: "the lease of another Unit", body: { ...AUGUST, leaseId: LEASE.company }, status: 400, error: "Lease not found" },
      { why: "a Unit of another Building", body: { ...AUGUST, tenantId: TENANT.bakara, unitId: UNIT.bakara, leaseId: LEASE.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
      { why: "a tenant of another Building", body: { ...AUGUST, tenantId: TENANT.bakara }, status: 403, error: "Tenant is not in your assigned buildings", mounts: ["manager"] },
      { why: "the lease of another Building", body: { ...AUGUST, leaseId: LEASE.bakara }, status: 400, error: "Lease not found" },
    ],
  },
  {
    route: "PUT /financial/invoices/:invoiceId",
    params: { invoiceId: INVOICE.due },
    body: { rentAmount: 380.5, dueDate: "2026-12-09", notes: "Agreed on the phone" },
    status: 200,
    money: true,
    audit: [],
    writes: { invoice: "~1", journal_entry: "+2 ~1", journal_line: "+4" },
    strangers: foreignSays("Invoice not found"),
    async saved({ changes, app }) {
      expect(changes.invoice.changed[0].after).toMatchObject({ id: INVOICE.due, rent_amount: 380.5, total_amount: 380.5, paid_amount: 0, balance: 380.5, due_date: "2026-12-09T00:00:00", notes: "Agreed on the phone", tenant_id: TENANT.nimco, period_start_date: "2026-12-01T00:00:00" });
      expect(await booked(app, changes)).toEqual({ INVOICE: ["RENT_RECEIVABLE -400", "UNCOLLECTED_OWNER_RENT 400"], "INVOICE 2": ["RENT_RECEIVABLE 380.5", "UNCOLLECTED_OWNER_RENT -380.5"] });
    },
    refuses: [
      { why: "nothing to change", body: {}, status: 400, error: "No fields to update" },
      { why: "a negative rent", body: { rentAmount: -1 }, status: 400, error: '{"rentAmount":["Too small: expected number to be >=0"]}' },
      { why: "a rent of nothing", body: { includeRent: true, rentAmount: 0 }, status: 400, error: '{"rentAmount":["Rent amount must be greater than 0 when including rent"]}' },
      { why: "less than is paid", params: { invoiceId: INVOICE.part }, body: { rentAmount: 150.49 }, status: 400, error: "Total cannot be less than amount already paid (150.5)" },
      { why: "another tenant, after a payment", params: { invoiceId: INVOICE.part }, body: { tenantId: TENANT.fartun }, status: 409, error: "Tenant, unit, and lease cannot be changed after payments are recorded" },
      { why: "the rent of a paid Invoice", params: { invoiceId: INVOICE.paid }, status: 409, error: "Paid invoices can only update notes, due date, and Waafi Pay settings" },
      { why: "a cancelled Invoice", params: { invoiceId: INVOICE.cancelled }, status: 409, error: "Cancelled invoices cannot be edited" },
      { why: "a month billed already", body: { periodStartDate: "2026-11-01", periodEndDate: "2026-11-30" }, status: 409, error: "An invoice for this billing period already exists (T-7002)." },
      { why: "another Company's tenant", body: { tenantId: TENANT.foreign }, status: 400, error: "Tenant not found" },
      { why: "another Company's Unit", body: { unitId: UNIT.foreign }, status: 400, error: "Unit not found" },
      { why: "another Company's lease", body: { leaseId: LEASE.foreign }, status: 400, error: "Lease not found" },
      { why: "another Company's Invoice", params: { invoiceId: INVOICE.foreign }, status: 404, error: "Invoice not found" },
      { why: "an Invoice of another Building", params: { invoiceId: INVOICE.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
      { why: "a tenant of another Building", body: { tenantId: TENANT.bakara }, status: 403, error: "Tenant is not in your assigned buildings", mounts: ["manager"] },
      { why: "a Unit of another Building", body: { unitId: UNIT.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
      { why: "the lease of another Building", body: { leaseId: LEASE.bakara }, status: 400, error: "Lease not found" },
    ],
  },
  {
    // An Invoice is never deleted, whatever its state: the right caller is told to cancel it, and no table changes.
    route: "DELETE /financial/invoices/:invoiceId",
    params: { invoiceId: INVOICE.due },
    status: 409,
    audit: [],
    writes: {},
    strangers: foreignSays("Invoice not found"),
    async saved({ answer, app }) {
      expect(answer.body).toEqual({ success: false, code: "INVOICE_DELETE_NOT_ALLOWED", error: NOT_DELETED("T-7001") });
      const rows = await app.rows();
      expect(rows.invoice.find((i) => i.id === INVOICE.due)).toMatchObject({ status: "OVERDUE", total_amount: 400, paid_amount: 0, balance: 400, is_deleted: false });
      expect(rows.journal_entry.filter((e) => e.source_type === "INVOICE" && e.source_id === INVOICE.due)).toHaveLength(1);
    },
    refuses: [
      { why: "an Invoice partly paid", params: { invoiceId: INVOICE.part }, status: 409, error: NOT_DELETED("T-7002") },
      { why: "an Invoice paid", params: { invoiceId: INVOICE.paid }, status: 409, error: NOT_DELETED("T-7003") },
      { why: "an Invoice cancelled", params: { invoiceId: INVOICE.cancelled }, status: 409, error: NOT_DELETED("T-7004") },
      { why: "an Invoice from before the books", params: { invoiceId: INVOICE.old }, status: 409, error: NOT_DELETED("T-7007") },
      { why: "another Company's Invoice", params: { invoiceId: INVOICE.foreign }, status: 404, error: "Invoice not found" },
      { why: "an Invoice that is none", params: { invoiceId: NOBODY }, status: 404, error: "Invoice not found" },
      { why: "bad input: an id that is none", params: { invoiceId: "nonsense" }, status: 404, error: "Invoice not found" },
      { why: "an Invoice of another Building", params: { invoiceId: INVOICE.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
      { why: "an Invoice of any Building of the Company", params: { invoiceId: INVOICE.bakara }, status: 409, error: NOT_DELETED("T-7005"), mounts: ["admin"] },
    ],
  },
  {
    route: "POST /financial/invoices/auto-generate",
    body: {},
    status: 201,
    money: true,
    audit: [],
    writes: { invoice: "+1", document_number_counter: "~1", journal_entry: "+1", journal_line: "+2" },
    strangers: OWN_RECORD,
    async saved({ changes, app, answer }) {
      expect(answer.body?.data).toEqual({ createdCount: 1, invoiceNumbers: ["INV-26-000001"] });
      expect(changes.invoice.added[0]).toMatchObject({ company_id: C, invoice_number: "INV-26-000001", lease_id: LEASE.company, tenant_id: TENANT.company, unit_id: UNIT.company, building_id: HODAN, rent_amount: 250.5, total_amount: 250.5, paid_amount: 0, balance: 250.5, includes_security_deposit: false });
      expect(dates(changes.invoice.added[0])).toEqual(["2026-12-01", "2026-12-31", "2026-12-05"]);
      expect(await booked(app, changes)).toEqual({ INVOICE: ["RENT_INCOME -250.5", "RENT_RECEIVABLE 250.5"] });
    },
    refuses: [{ why: "a period for services that is not one", body: { utilitiesPeriod: "NEXT_YEAR" }, status: 400, error: /^\{"utilitiesPeriod":/ }],
  },
  {
    route: "POST /financial/invoices/bulk-generate",
    // December and the missed November, 250.50 each, the deposit of 200 and waste 5.25.
    body: DECEMBER_RUN,
    status: 201,
    money: true,
    audit: [],
    writes: { invoice: "+1", utility_charge: "+1", document_number_counter: "~1", journal_entry: "+1", journal_line: "+4" },
    strangers: { [FOREIGN_ADMIN]: [201, /"createdCount":0,.*"Lease not eligible"/], [FOREIGN_MANAGER]: [403, "Building not in your assignments"] },
    async saved({ changes, app, answer }) {
      expect(answer.body?.data).toEqual({ createdCount: 1, skippedCount: 0, invoiceNumbers: ["INV-26-000001"], errors: [] });
      const [invoice] = changes.invoice.added;
      expect(invoice).toMatchObject({ company_id: C, lease_id: LEASE.company, tenant_id: TENANT.company, building_id: HODAN, rent_amount: 501, security_deposit_amount: 200, includes_security_deposit: true, waste_amount: 5.25, total_amount: 706.25, paid_amount: 0, balance: 706.25 });
      expect(dates(invoice)).toEqual(["2026-11-01", "2026-12-31", "2026-12-05"]);
      expect((invoice.rent_periods as Array<{ amount: number }>).map((p) => p.amount)).toEqual([250.5, 250.5]);
      expect(changes.utility_charge.added[0]).toMatchObject({ type: "WASTE", amount: 5.25, invoice_id: invoice.id, lease_id: LEASE.company });
      expect(await booked(app, changes)).toEqual({ INVOICE: ["RENT_INCOME -501", "RENT_RECEIVABLE 706.25", "SECURITY_DEPOSITS_HELD -200", "UTILITY_INCOME -5.25"] });
    },
    refuses: [
      { why: "no lease", body: { ...DECEMBER_RUN, selections: [] }, status: 400, error: '{"selections":["Too small: expected array to have >=1 items"]}' },
      { why: "a period that ends before it starts", body: { ...DECEMBER_RUN, periodEnd: "2026-11-01" }, status: 400, error: "periodEnd must be after periodStart" },
      { why: "a lease of another Building", body: { ...DECEMBER_RUN, selections: [{ leaseId: LEASE.company }, { leaseId: LEASE.bakara }] }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  },
  // ------------------------------------------------------------------ Owner Invoices
  {
    route: "POST /financial/owner-invoices",
    body: OWNER_DECEMBER,
    status: 201,
    money: true,
    audit: { action: "CREATE", entity_type: "INVOICE", company_id: null },
    writes: { owner_invoice: "+1", owner_invoice_line: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: { ...foreignSays("Owner not found"), [OTHER_BUILDING]: [403, "This owner invoice covers units outside your buildings"] },
    async saved({ changes, app, actor }) {
      const [invoice] = changes.owner_invoice.added;
      expect(invoice).toMatchObject({ company_id: C, owner_id: NIMCO.id, period_key: "2026-12", unit_count: 1, total_amount: 62.75, paid_amount: 0, balance: 62.75, invoice_date: "2026-12-02T00:00:00", due_date: "2026-12-20T00:00:00", created_by_id: actor!.id });
      expect(invoice.invoice_number).toMatch(/^OSC-2026-\d{4}$/);
      expect(changes.owner_invoice_line.added[0]).toMatchObject({ owner_invoice_id: invoice.id, unit_id: UNIT.nimco, building_id: HODAN, rate: 62.75, amount: 62.75, rate_source: "MANUAL" });
      expect(await booked(app, changes)).toEqual({ OWNER_INVOICE: ["OWNER_RECEIVABLE 62.75", "OWNER_SERVICE_CHARGE_INCOME -62.75"] });
    },
    refuses: [
      { why: "no Unit", body: { ...OWNER_DECEMBER, lines: [] }, status: 400, error: '{"lines":["Add at least one unit"]}' },
      { why: "a negative rate", body: ownerLine(UNIT.nimco, -1), status: 400, error: '{"lines":["Too small: expected number to be >=0"]}' },
      { why: "a total of nothing", body: ownerLine(UNIT.nimco, 0), status: 400, error: "Total must be greater than zero" },
      { why: "one Unit twice", body: { ...OWNER_DECEMBER, lines: [...OWNER_DECEMBER.lines, ...OWNER_DECEMBER.lines] }, status: 400, error: "A unit appears on more than one line" },
      { why: "a month that is not one", body: { ...OWNER_DECEMBER, month: "2026-13" }, status: 400, error: '{"month":["Month must be YYYY-MM"]}' },
      { why: "a month billed already", body: { ...OWNER_DECEMBER, month: "2026-11" }, status: 409, error: /^Nimco already has owner invoice OSC-2026-\d{4} for 2026-11$/ },
      { why: "another Owner's Unit", body: ownerLine(UNIT.fartun, 5), status: 400, error: "1 unit(s) were not owned by Nimco on 2026-12-01" },
      { why: "another Company's Owner", body: { ...OWNER_DECEMBER, ownerId: D_OWNER.id }, status: 404, error: "Owner not found" },
      { why: "an Owner of another Building", body: { ...ownerLine(UNIT.bakara, 5), ownerId: LUUL.id }, status: 403, error: "This owner invoice covers units outside your buildings", mounts: ["manager"] },
    ],
  },
  {
    route: "POST /financial/owner-invoices/generate",
    body: { month: "2026-12", ownerIds: [NIMCO.id, FARTUN.id] },
    status: 201,
    money: true,
    audit: { action: "CREATE", entity_type: "INVOICE", entity_id: "owner-invoices-2026-12", company_id: null },
    writes: { owner_invoice: "+2", owner_invoice_line: "+2", journal_entry: "+2", journal_line: "+4" },
    strangers: OWN_RECORD,
    async saved({ changes, app, answer }) {
      expect(answer.body?.data).toMatchObject({ skipped: [], created: [{ ownerName: "Fartun", totalAmount: 24.25 }, { ownerName: "Nimco", totalAmount: 35.5 }] });
      expect(Object.fromEntries(changes.owner_invoice.added.map((i) => [i.owner_id, [i.period_key, i.total_amount, i.balance]]))).toEqual({ [NIMCO.id]: ["2026-12", 35.5, 35.5], [FARTUN.id]: ["2026-12", 24.25, 24.25] });
      expect(new Set(changes.owner_invoice.added.map((i) => i.invoice_number)).size).toBe(2);
      expect(await booked(app, changes)).toEqual({ OWNER_INVOICE: ["OWNER_RECEIVABLE 24.25", "OWNER_SERVICE_CHARGE_INCOME -24.25"], "OWNER_INVOICE 2": ["OWNER_RECEIVABLE 35.5", "OWNER_SERVICE_CHARGE_INCOME -35.5"] });
    },
    refuses: [
      { why: "no month", body: {}, status: 400, error: '{"month":["Invalid input: expected string, received undefined"]}' },
      { why: "a due day that is not one", body: { month: "2026-12", dueDate: "soon" }, status: 400, error: '{"dueDate":["Date must be YYYY-MM-DD"]}' },
    ],
  },
  {
    route: "POST /financial/owner-invoices/:ownerInvoiceId/cancel",
    params: madeId("ownerInvoiceId", "ownerInvoice"),
    body: REASON,
    status: 200,
    money: true,
    audit: { action: "UPDATE", entity_type: "INVOICE", company_id: null },
    writes: { owner_invoice: "~1", journal_entry: "+1 ~1", journal_line: "+2" },
    strangers: { ...foreignSays("Owner invoice not found"), [OTHER_BUILDING]: [403, "This owner invoice covers units outside your buildings"] },
    async saved({ changes, app, actor }) {
      expect(changes.owner_invoice.changed[0].after).toMatchObject({ id: made.ownerInvoice, status: "CANCELLED", total_amount: 45, paid_amount: 0, balance: 0, cancel_reason: REASON.reason, cancelled_by_id: actor!.id });
      expect(await booked(app, changes)).toEqual({ OWNER_INVOICE: ["OWNER_RECEIVABLE -45", "OWNER_SERVICE_CHARGE_INCOME 45"] });
    },
    refuses: [
      { why: "no reason", body: {}, status: 400, error: '{"reason":["Invalid input: expected string, received undefined"]}' },
      { why: "one with a payment", params: madeId("ownerInvoiceId", "ownerInvoicePart"), status: 409, error: "Cancel this owner invoice's payments first — an owner invoice with active payments cannot be cancelled" },
      { why: "a cancelled one", params: madeId("ownerInvoiceId", "ownerInvoiceCancelled"), status: 409, error: "Owner invoice is already cancelled" },
      { why: "another Company's", params: madeId("ownerInvoiceId", "ownerInvoiceForeign"), status: 404, error: "Owner invoice not found" },
      { why: "one of another Building", params: madeId("ownerInvoiceId", "ownerInvoiceBakara"), status: 403, error: "This owner invoice covers units outside your buildings", mounts: ["manager"] },
    ],
  },
  {
    route: "POST /financial/owner-invoices/:ownerInvoiceId/send",
    params: madeId("ownerInvoiceId", "ownerInvoice"),
    body: { channels: ["sms"] },
    status: 200,
    audit: [],
    writes: { sms_message: "+1", outbound_message: "+1" },
    strangers: { ...foreignSays("Owner invoice not found"), [OTHER_BUILDING]: [404, "Owner invoice not found"] },
    saved({ changes, app }) {
      expect(changes.sms_message.added[0]).toMatchObject({ company_id: C, to_phone: "252615550102", status: "SENT", user_id: NIMCO.id });
      expect(app.sent).toHaveLength(1);
      expect(app.sent[0].message).toContain("45");
      expect(changes.outbound_message.added[0]).toMatchObject({ company_id: C, channel: "SMS", to: "252615550102", body: app.sent[0].message, status: "SENT", error: null, provider_message_id: changes.sms_message.added[0].provider_message_id });
    },
    refuses: [
      { why: "no channel", body: { channels: [] }, status: 400, error: '{"channels":["Too small: expected array to have >=1 items"]}' },
      { why: "a cancelled one", params: madeId("ownerInvoiceId", "ownerInvoiceCancelled"), status: 400, error: "Cannot send a cancelled owner invoice" },
      { why: "another Company's", params: madeId("ownerInvoiceId", "ownerInvoiceForeign"), status: 404, error: "Owner invoice not found" },
      { why: "one of another Building", params: madeId("ownerInvoiceId", "ownerInvoiceBakara"), status: 404, error: "Owner invoice not found", mounts: ["manager"] },
    ],
  },
];

// ------------------------------------------------------------------ more than one request

type Send = (app: SaveRouteApp) => Promise<Answer>;
const sender = (actor: Actor, method: string, to: string | (() => string), body: unknown = {}): Send => (app) => app.request(actor, method, `/${actor.role.toLowerCase()}${typeof to === "string" ? to : to()}`, body);
/** Sends and expects the status. */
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

/** Makes something, undoes it, and finds every figure of money where it was. `undo` gets the id of the row made in `table`. */
const undone = (title: string, table: string, make: Send, status: number, ...undo: Array<(id: string) => Send>) => ({
  title: `${title}: every figure of money is back where it was`,
  async run(app: SaveRouteApp) {
    const before = await app.rows();
    const made = await changesOfRun(app, () => ok(make(app), status));
    expect(made[table].added).toHaveLength(1);
    expect(figures(await app.rows())).not.toEqual(figures(before));
    for (const step of undo) await ok(step(String(made[table].added[0].id))(app));
    expect(figures(await app.rows())).toEqual(figures(before));
  },
});

/** An expense changed and changed back. `moved` looks at what the first change wrote and at its answer. */
const changedBack = (title: string, id: string, change: object, back: object, moved: (changes: Changes, app: SaveRouteApp, answer: Answer) => Promise<void>) => ({
  title: `an expense, ${title}: the old figures are undone and the new ones made once, and changed back all is as it was`,
  async run(app: SaveRouteApp) {
    const before = await app.rows();
    let answer!: Answer;
    const changes = await changesOfRun(app, async () => void (answer = await ok(app.request(MANAGER, "PUT", `/manager/expenses/${id}`, change))));
    await moved(changes, app, answer);
    const backAgain = await ok(app.request(MANAGER, "PUT", `/manager/expenses/${id}`, back));
    expect(backAgain.body).not.toHaveProperty("warning");
    expect(figures(await app.rows())).toEqual(figures(before));
  },
});
const moves = (changes: Changes) => changes.account_transaction.added.map((m) => [m.account_id, m.type, m.amount]).sort();

/**
 * The same request twice: `table` gains `rows` rows and the figures are those of one. `second` is what the later one is
 * told. Where `atOnce` is given the two are also sent together, and `lock` is the table both wait to write.
 */
const twice = (title: string, [table, rows]: [string, number], first: number, second: [status: number, says: string | RegExp], send: Send, together?: { lock: string; second: [status: number, says: string | RegExp] }) =>
  (["one after the other", ...(together ? (["both at once"] as const) : [])] as const).map((how) => ({
    title: `the same request twice, ${how}: ${title}`,
    async run(app: SaveRouteApp) {
      let answers: Answer[] = [];
      const changes = await changesOfRun(app, async () => {
        if (how === "one after the other") return void (answers = [await send(app), await send(app)]);
        const race = await app.atOnce(together!.lock, [() => send(app), () => send(app)]);
        expect(race.waited, "requests under way at once").toBe(2);
        answers = race.answers.sort((a, b) => a.status - b.status || (b.body?.data?.createdCount ?? 0) - (a.body?.data?.createdCount ?? 0) || (b.body?.data?.created?.length ?? 0) - (a.body?.data?.created?.length ?? 0));
      });
      const [status, says] = how === "both at once" ? together!.second : second;
      expect([answers[0].status, answers[1].status, said(answers[1])]).toEqual([first, status, typeof says === "string" ? says : expect.stringMatching(says)]);
      expect(changes[table]?.added).toHaveLength(rows);
      const lists = answers.map((a) => a.body?.data?.created);
      if (lists.every(Array.isArray)) expect(lists.flat().map((one) => one.id).sort()).toEqual(changes[table].added.map((row) => row.id).sort());
    },
  }));

const MADE_NONE = /"createdCount":0/;
/** Nimco, of HODAN, owns a second Unit, in BAKARA, at 12 a month; her Owner Invoice of September is for that one only. */
const SEPTEMBER = { ...OWNER_DECEMBER, month: "2026-09", invoiceDate: "2026-09-02", dueDate: "2026-09-20" };
async function nimcoOwnsInBakara(app: SaveRouteApp): Promise<{ id: string; invoiceNumber: string }> {
  const [id, at] = [hexId(0x1a01), { updated_at: day("2026-11-20") }];
  await app.insert("unit", { id, company_id: C, building_id: BAKARA, unit_number: "second", floor_number: 1, status: "OCCUPIED", ...at });
  await app.insert("pm_rental_profiles", { id, unit_id: id, company_id: C, status: "OCCUPIED", service_charge_override: 12, ...at });
  await app.insert("ownership", { id, company_id: C, unit_id: id, owner_id: NIMCO.id, person_id: NIMCO.id, start_date: day("2025-01-01"), is_active: true, occupancy_type: "RENTAL", ...at });
  const billed = await ok(app.request(ADMIN, "POST", "/admin/financial/owner-invoices", { ...SEPTEMBER, lines: [{ unitId: id, rate: 12 }] }), 201);
  const { id: invoiceId, invoiceNumber } = billed.body!.data as { id: string; invoiceNumber: string };
  return { id: invoiceId, invoiceNumber };
}

const [NO_OWNER_INVOICE, NO_OWNER_PAYMENT] = ["Owner invoice not found", "Owner invoice payment not found"];
const mountOf = (who: Actor) => (who === ADMIN ? "admin" : "manager");
/**
 * Nimco's Owner Invoices, each partly paid: `his` is of HODAN only (MANAGER's Building), `other` of BAKARA only
 * (OTHER_MANAGER's) and `both` has a line in each. `look` is called before `both` is made, and before it is paid.
 */
async function ownerInvoicesOfThreeKinds(app: SaveRouteApp, look: (stage: string) => Promise<void> = async () => undefined) {
  const post = async (of: string, body: object) => ((await ok(app.request(ADMIN, "POST", `/admin/financial/owner-invoices${of}`, body), 201)).body!.data as { id: string }).id;
  const invoice = { his: made.ownerInvoice, other: (await nimcoOwnsInBakara(app)).id, both: "" };
  const BANK = { source: "ACCOUNT", accountId: CASH.bank, paymentMethodId: METHOD };
  const payment = { his: await post(`/${invoice.his}/payments`, { amount: 20, ...BANK }), other: await post(`/${invoice.other}/payments`, { amount: 4, ...BANK }), both: "" };
  await look("no invoice of both");
  invoice.both = await post("", { ...OWNER_DECEMBER, lines: [...OWNER_DECEMBER.lines, { unitId: hexId(0x1a01), rate: 12 }] });
  await look("one of both, not paid");
  payment.both = await post(`/${invoice.both}/payments`, { amount: 10, source: "OWNER_BALANCE" });
  return { invoice, payment };
}
/** `both`'s line in BAKARA is of a Unit with no Building: outside every manager's Buildings too. */
const noBuilding = (app: SaveRouteApp, invoiceId: string) => app.raw.$executeRawUnsafe(`UPDATE owner_invoice_line SET building_id = NULL WHERE owner_invoice_id = '${invoiceId}' AND building_id = '${BAKARA}'`);

const also = [
  {
    title: "the preview and the run of a month's Owner Invoices, for an Owner of two Buildings: a manager is given his own Building's Units and Owner Invoices, an admin all",
    async run(app: SaveRouteApp) {
      const september = await nimcoOwnsInBakara(app);
      const november = (await app.rows()).owner_invoice.find((i) => i.id === made.ownerInvoice)!;
      const NOVEMBER = { id: november.id, invoiceNumber: november.invoice_number };
      const seen: Record<string, unknown> = {};
      for (const [who, mount, whose] of [[MANAGER, "manager", "HODAN"], [OTHER_MANAGER, "manager", "BAKARA"], [ADMIN, "admin", "all"]] as const) {
        for (const month of ["2026-09", "2026-11", "2026-12"]) {
          const { rows } = (await ok(app.request(who, "GET", `/${mount}/financial/owner-invoices/generate/preview?month=${month}`))).body!.data as { rows: { owner: { id: string }; unitCount: number; totalAmount: number; status: string; existingInvoice: unknown }[] };
          const row = rows.find((r) => r.owner.id === NIMCO.id)!;
          seen[`${whose} ${month}`] = [row.unitCount, row.totalAmount, row.status, row.existingInvoice];
        }
        const run = (await ok(app.request(who, "POST", `/${mount}/financial/owner-invoices/generate`, { month: "2026-09", ownerIds: [NIMCO.id] }), 201)).body!.data as { created: unknown[]; skipped: { reason: string }[] };
        seen[`${whose} run`] = [run.created.length, run.skipped.map((s) => s.reason)];
      }
      expect(seen).toEqual({
        "HODAN 2026-09": [1, 35.5, "ALREADY_INVOICED", null],
        "HODAN 2026-11": [1, 35.5, "ALREADY_INVOICED", NOVEMBER],
        "HODAN 2026-12": [1, 35.5, "OUT_OF_SCOPE", null],
        "HODAN run": [0, ["Already invoiced"]],
        "BAKARA 2026-09": [1, 12, "ALREADY_INVOICED", september],
        "BAKARA 2026-11": [1, 12, "ALREADY_INVOICED", null],
        "BAKARA 2026-12": [1, 12, "OUT_OF_SCOPE", null],
        "BAKARA run": [0, [`Already invoiced (${september.invoiceNumber})`]],
        "all 2026-09": [2, 47.5, "ALREADY_INVOICED", september],
        "all 2026-11": [2, 47.5, "ALREADY_INVOICED", NOVEMBER],
        "all 2026-12": [2, 47.5, "READY", null],
        "all run": [0, [`Already invoiced (${september.invoiceNumber})`]],
      });
    },
  },
  {
    title: "an Owner Invoice of an Owner's Units in two Buildings, read: a manager is given his own Building's lines and what they bill, an admin all",
    async run(app: SaveRouteApp) {
      await nimcoOwnsInBakara(app);
      const both = [...OWNER_DECEMBER.lines, { unitId: hexId(0x1a01), rate: 12 }];
      const { id } = (await ok(app.request(ADMIN, "POST", "/admin/financial/owner-invoices", { ...OWNER_DECEMBER, lines: both }), 201)).body!.data as { id: string };
      await ok(app.request(ADMIN, "POST", `/admin/financial/owner-invoices/${id}/payments`, { amount: 10, source: "ACCOUNT", accountId: CASH.bank, paymentMethodId: METHOD }), 201);
      type Read = { unitCount: number; totalAmount: number; paidAmount: number | null; balance: number | null; status: string; isOverdue: boolean };
      type Detail = Read & { lines: { buildingId: string; amount: number }[]; summary: { totalUnits: number; totalAmount: number }; payments: unknown[]; ownerBalance: number | null; maxFromBalance: number | null };
      const figures = (r: Read) => [r.unitCount, r.totalAmount, r.paidAmount, r.balance, r.status, r.isOverdue];
      const seen: unknown[] = [];
      for (const [who, mount] of [[MANAGER, "manager"], [OTHER_MANAGER, "manager"], [ADMIN, "admin"]] as const) {
        const get = async (of: string) => (await ok(app.request(who, "GET", `/${mount}/financial/owner-invoices${of}`))).body!.data;
        const [row] = (await get(`?month=2026-12&ownerId=${NIMCO.id}`)) as Read[];
        const { count, billed, collected, outstanding } = (await get(`/kpis?month=2026-12&ownerId=${NIMCO.id}`)) as Record<string, number | null>;
        const page = (await get(`/${id}`)) as Detail;
        const { units, totalAmount, amount, remainingBalance, paidAmount } = ((await get(`/${id}/message-context`)) as { mergeVars: Record<string, string> }).mergeVars;
        seen.push({
          listed: [Object.keys(row).includes("lines"), ...figures(row)],
          totals: [count, billed, collected, outstanding],
          page: figures(page),
          lines: page.lines.map((l) => [l.buildingId, l.amount]).sort(),
          summary: [page.summary.totalUnits, page.summary.totalAmount],
          payments: page.payments.length,
          owner: [page.ownerBalance === null, page.maxFromBalance === null],
          message: [units, totalAmount, amount, remainingBalance, paidAmount],
        });
      }
      const his = (building: string, bills: number, inWords: string) => ({
        listed: [false, 1, bills, null, null, "PARTIALLY_PAID", false],
        totals: [1, bills, null, null],
        page: [1, bills, null, null, "PARTIALLY_PAID", false],
        lines: [[building, bills]],
        summary: [1, bills],
        payments: 0,
        owner: [true, true],
        message: ["1 unit", inWords, undefined, undefined, undefined],
      });
      expect(seen).toEqual([
        his(HODAN, 62.75, "$62.75"),
        his(BAKARA, 12, "$12.00"),
        {
          listed: [false, 2, 74.75, 10, 64.75, "PARTIALLY_PAID", false],
          totals: [1, 74.75, 10, 64.75],
          page: [2, 74.75, 10, 64.75, "PARTIALLY_PAID", false],
          lines: [[HODAN, 62.75], [BAKARA, 12]].sort(),
          summary: [2, 74.75],
          payments: 1,
          owner: [false, false],
          message: ["2 units", "$74.75", "$64.75", "$64.75", "$10.00"],
        },
      ]);
    },
  },
  {
    title: "the payments of Owner Invoices, read: a manager is given those of an invoice all in his Buildings, an admin all",
    async run(app: SaveRouteApp) {
      const { invoice, payment } = await ownerInvoicesOfThreeKinds(app);
      type Payment = { id: string; amount: number; invoiceBalanceAfter: number; ownerBalanceAfter: number | null; ownerInvoice: { totalAmount: number; balance: number; status: string } };
      const given = (p: Payment) => [p.amount, p.invoiceBalanceAfter, p.ownerBalanceAfter !== null, p.ownerInvoice.totalAmount, p.ownerInvoice.balance, p.ownerInvoice.status];
      const read = async (who: Actor) => {
        const get = (of: string) => app.request(who, "GET", `/${mountOf(who)}/financial/owner-invoice-payments${of}`);
        const list = (await ok(get(`?ownerId=${NIMCO.id}`))).body! as unknown as { data: Payment[]; pagination: { totalItems: number } };
        const seen: Record<string, unknown> = { count: list.pagination.totalItems, listed: list.data.map((p) => Object.entries(payment).find(([, id]) => id === p.id)![0]).sort() };
        for (const [name, id] of Object.entries(payment)) {
          const [one, message] = [await get(`/${id}`), await get(`/${id}/message-context`)];
          const vars = (message.body?.data as { mergeVars: Record<string, string> } | undefined)?.mergeVars;
          seen[name] = [one.status, one.status === 200 ? given(one.body!.data as Payment) : said(one), message.status, vars ? [vars.amount, vars.remainingBalance] : said(message)];
        }
        return seen;
      };
      const his = [200, [20, 25, false, 45, 25, "PARTIALLY_PAID"], 200, ["$20.00", "$25.00"]];
      const other = [200, [4, 8, false, 12, 8, "PARTIALLY_PAID"], 200, ["$4.00", "$8.00"]];
      const both = [200, [10, 64.75, true, 74.75, 64.75, "PARTIALLY_PAID"], 200, ["$10.00", "$64.75"]];
      const absent = [404, NO_OWNER_PAYMENT, 404, NO_OWNER_PAYMENT];
      const seen = { manager: await read(MANAGER), otherManager: await read(OTHER_MANAGER), admin: await read(ADMIN) };
      expect(seen).toEqual({
        manager: { count: 1, listed: ["his"], his, other: absent, both: absent },
        otherManager: { count: 1, listed: ["other"], his: absent, other, both: absent },
        admin: { count: 3, listed: ["both", "his", "other"], his, other, both },
      });
      await noBuilding(app, invoice.both);
      expect(await read(MANAGER), "a line with no Building").toEqual(seen.manager);
    },
  },
  {
    title: "an Owner Invoice and the receipt of its payment, sent: a manager sends those of an invoice all in his Buildings, an admin all",
    async run(app: SaveRouteApp) {
      const { invoice, payment } = await ownerInvoicesOfThreeKinds(app);
      const send = async (who: Actor) => {
        const seen: Record<string, unknown> = {};
        for (const name of ["his", "other", "both"] as const) {
          for (const [kind, of] of [["invoice", `owner-invoices/${invoice[name]}`], ["receipt", `owner-invoice-payments/${payment[name]}`]]) {
            const [before, texts] = [await app.rows(), app.sent.length];
            const answer = await app.request(who, "POST", `/${mountOf(who)}/financial/${of}/send`, { channels: ["sms"], toPhone: "0615550199", messages: { sms: "{invoiceNumber}: {amount}" } });
            const kept = changesOf(before, await app.rows());
            seen[`${name}, ${kind}`] = [answer.status, answer.status === 200 ? null : said(answer), app.sent.length - texts, kept.outbound_message?.added.length ?? 0];
          }
        }
        return seen;
      };
      const SENT = [200, null, 1, 1];
      const sent = (name: string) => ({ [`${name}, invoice`]: SENT, [`${name}, receipt`]: SENT });
      const absent = (name: string) => ({ [`${name}, invoice`]: [404, NO_OWNER_INVOICE, 0, 0], [`${name}, receipt`]: [404, NO_OWNER_PAYMENT, 0, 0] });
      const part = { "both, invoice": [403, "This owner invoice covers units outside your buildings", 0, 0], "both, receipt": [404, NO_OWNER_PAYMENT, 0, 0] };
      const seen = { manager: await send(MANAGER), otherManager: await send(OTHER_MANAGER), admin: await send(ADMIN) };
      expect(seen).toEqual({
        manager: { ...sent("his"), ...absent("other"), ...part },
        otherManager: { ...absent("his"), ...sent("other"), ...part },
        admin: { ...sent("his"), ...sent("other"), ...sent("both") },
      });
      await noBuilding(app, invoice.both);
      expect(await send(MANAGER), "a line with no Building").toEqual(seen.manager);
    },
  },
  {
    title: "the service charge due and paid on an Owner's page: for a manager of invoices all in his Buildings, and left out when one of them is not; for an admin of all",
    async run(app: SaveRouteApp) {
      const seen: Record<string, unknown> = {};
      const look = async (stage: string) => {
        const of: unknown[] = [];
        for (const who of [MANAGER, OTHER_MANAGER, ADMIN]) {
          const { serviceCharge } = (await ok(app.request(who, "GET", `/${mountOf(who)}/owners/${NIMCO.id}/summary`))).body!.data as { serviceCharge: Record<string, number | null> };
          of.push([serviceCharge.outstanding, serviceCharge.openInvoices, serviceCharge.paidThisYear]);
        }
        seen[stage] = of;
      };
      const { invoice } = await ownerInvoicesOfThreeKinds(app, look);
      await look("one of both, partly paid");
      await noBuilding(app, invoice.both);
      await look("its other line with no Building");
      // MANAGER, OTHER_MANAGER and ADMIN: what is owed, the invoices it is owed on, and what was paid this year.
      expect(seen).toEqual({
        "no invoice of both": [[25, 1, 20], [8, 1, 4], [33, 2, 24]],
        "one of both, not paid": [[null, 2, 20], [null, 2, 4], [107.75, 3, 24]],
        "one of both, partly paid": [[null, 2, null], [null, 2, null], [97.75, 3, 34]],
        "its other line with no Building": [[null, 2, null], [8, 1, 4], [97.75, 3, 34]],
      });
    },
  },
  {
    title: "an Owner's ledger balance, wherever it is read: given to a manager when every Unit the Owner holds or held is in his Buildings, and to an admin always",
    async run(app: SaveRouteApp) {
      const post = async (to: string, body: object) => ((await ok(app.request(ADMIN, "POST", `/admin${to}`, body), 201)).body!.data as { id: string }).id;
      // Two entries that have no Unit: a top-up, and an Owner Invoice paid from the balance.
      await post(`/owners/${NIMCO.id}/top-up`, { amount: 30, accountId: CASH.bank });
      const payment = await post(`/financial/owner-invoices/${made.ownerInvoice}/payments`, { amount: 5, source: "OWNER_BALANCE" });
      const { getOwnerBalance, ownersWithBalanceGiven } = await import("@/services/owner-ledger.service");
      const [nimco, luul] = [await getOwnerBalance(NIMCO.id, C), await getOwnerBalance(LUUL.id, C)];
      expect(nimco).toBeGreaterThan(40);

      /** What one asker is told of NIMCO's balance; the status where he is refused. */
      const told = async (who: Actor) => {
        const get = async (of: string, pick: (data: any) => unknown) => {
          const answer = await app.request(who, "GET", `/${mountOf(who)}${of}`);
          return answer.status === 200 ? pick(answer.body!.data) : answer.status;
        };
        return {
          list: await get("/financial/owner-payments?search=nimco", ([owner]) => (owner ? owner.balance : "not listed")),
          ledger: await get(`/owners/${NIMCO.id}/ledger`, (d) => d.balance),
          rows: await get(`/owners/${NIMCO.id}/ledger`, (d) => d.transactions.some((t: object) => "runningBalance" in t)),
          owner: await get(`/owners/${NIMCO.id}`, (d) => d.balance),
          card: await get(`/owners/${NIMCO.id}/summary`, (d) => d.balance),
          unit: await get(`/units/${UNIT.nimco}/assignment`, (d) => d.ownerBalance),
          draft: await get(`/financial/owner-invoices/draft?ownerId=${NIMCO.id}&month=2026-12`, (d) => d.ownerBalance),
          invoice: await get(`/financial/owner-invoices/${made.ownerInvoice}`, (d) => [d.ownerBalance, d.maxFromBalance, d.payments[0].ownerBalanceAfter]),
          payment: await get(`/financial/owner-invoice-payments/${payment}`, (d) => d.ownerBalanceAfter),
          payments: await get(`/financial/owner-invoice-payments?ownerId=${NIMCO.id}`, (d) => d.map((p: { ownerBalanceAfter: number | null }) => p.ownerBalanceAfter)),
        };
      };
      const given = { list: nimco, ledger: nimco, rows: false, owner: nimco, card: nimco, unit: nimco, draft: nimco, invoice: [nimco, 40, nimco], payment: nimco, payments: [nimco] };
      const hidden = { list: null, ledger: null, rows: false, owner: null, card: null, unit: null, draft: null, invoice: [null, null, null], payment: null, payments: [null] };
      const elsewhere = { list: "not listed", ledger: 403, rows: 403, owner: 403, card: 403, unit: 403, draft: 403, invoice: 404, payment: 404, payments: [] };
      const his = { ...hidden, unit: 403, draft: 403, invoice: 404, payment: 404, payments: [] };
      const all = { ...given, rows: true };
      const look = async () => ({ manager: await told(MANAGER), otherManager: await told(OTHER_MANAGER), admin: await told(ADMIN) });
      expect(await look(), "every Unit in HODAN").toEqual({ manager: given, otherManager: elsewhere, admin: all });

      const second = hexId(0x1a01);
      const [at, sql] = [{ updated_at: day("2026-11-20") }, (text: string) => app.raw.$executeRawUnsafe(text)];
      await app.insert("unit", { id: second, company_id: C, building_id: BAKARA, unit_number: "second", floor_number: 1, status: "OCCUPIED", ...at });
      await app.insert("pm_rental_profiles", { id: second, unit_id: second, company_id: C, status: "OCCUPIED", service_charge_override: 12, ...at });
      await app.insert("ownership", { id: second, company_id: C, unit_id: second, owner_id: NIMCO.id, person_id: NIMCO.id, start_date: day("2025-01-01"), is_active: true, occupancy_type: "RENTAL", ...at });
      // The draft is refused as before: she held a Unit outside the manager's Buildings that month.
      expect(await look(), "a second Unit, in BAKARA").toEqual({ manager: { ...hidden, draft: 403 }, otherManager: his, admin: all });

      await sql(`UPDATE ownership SET is_active = false, end_date = '2026-02-01' WHERE id = '${second}'`);
      expect(await look(), "the second Unit's ownership ended").toEqual({ manager: hidden, otherManager: elsewhere, admin: all });
      await sql(`UPDATE unit SET building_id = NULL WHERE id = '${second}'`);
      expect(await told(MANAGER), "the second Unit has no Building").toEqual(hidden);
      await sql(`UPDATE unit SET building_id = '${HODAN}' WHERE id = '${second}'`);
      expect(await told(MANAGER), "the second Unit is in HODAN").toEqual(given);

      // The Unit is off her record, and an entry of it stands in her ledger.
      await sql(`UPDATE unit SET building_id = '${BAKARA}' WHERE id = '${second}'`);
      await sql(`UPDATE ownership SET is_deleted = true WHERE id = '${second}'`);
      expect(await told(MANAGER), "nothing of the second Unit").toEqual(given);
      await app.insert("owner_ledger_transaction", { id: second, company_id: C, owner_id: NIMCO.id, unit_id: second, type: "RENT_INCOME", amount: 1, running_balance: nimco, created_at: day("2026-01-02"), ...at });
      expect(await told(MANAGER), "an entry of the second Unit").toEqual(hidden);
      await sql(`UPDATE owner_ledger_transaction SET is_deleted = true WHERE id = '${second}'`);
      expect(await told(MANAGER), "the entry taken back").toEqual(given);

      // The second manager, of an Owner all in his Building; a new Owner; and a manager of no Building.
      const balance = async (who: Actor, ownerId: string) => ((await ok(app.request(who, "GET", `/${mountOf(who)}/owners/${ownerId}/summary`))).body!.data as { balance: number | null }).balance;
      expect([await balance(OTHER_MANAGER, LUUL.id), await balance(ADMIN, LUUL.id)]).toEqual([luul, luul]);
      const fresh = hexId(0xa0ff);
      await app.insert("user", { id: fresh, company_id: C, email: "sahra@example.test", name: "Sahra", role: "PROPERTY_OWNER", is_active: true, ...at });
      expect([await balance(MANAGER, fresh), await balance(ADMIN, fresh)]).toEqual([0, 0]);
      expect([...(await ownersWithBalanceGiven(C, [NIMCO.id, fresh], []))]).toEqual([]);
    },
  },
  {
    title: "an Owner's ledger balance after an Ownership is taken off the record: withheld from a manager while an Owner Invoice has a line outside his Buildings; and a list decides each Owner on its own",
    async run(app: SaveRouteApp) {
      const { getOwnerBalance } = await import("@/services/owner-ledger.service");
      // A Unit in BAKARA, billed on an Owner Invoice of its own that is paid from the balance: an entry with no Unit.
      const { id: september } = await nimcoOwnsInBakara(app);
      await ok(app.request(ADMIN, "POST", `/admin/financial/owner-invoices/${september}/payments`, { amount: 5, source: "OWNER_BALANCE" }), 201);
      await ok(app.request(ADMIN, "POST", `/admin/owners/${FARTUN.id}/top-up`, { amount: 30, accountId: CASH.bank }), 201);
      await ok(app.request(ADMIN, "DELETE", `/admin/ownerships/${hexId(0x1a01)}`));
      const [nimco, fartun] = [await getOwnerBalance(NIMCO.id, C), await getOwnerBalance(FARTUN.id, C)];
      const line = (building: string) => app.raw.$executeRawUnsafe(`UPDATE owner_invoice_line SET building_id = ${building} WHERE owner_invoice_id = '${september}'`);
      /** NIMCO and FARTUN in one list. */
      const list = async (who: Actor) => {
        const owners = (await ok(app.request(who, "GET", `/${mountOf(who)}/financial/owner-payments`))).body!.data as unknown as { id: string; balance: number | null }[];
        return [NIMCO.id, FARTUN.id].map((id) => owners.find((o) => o.id === id)!.balance);
      };
      const seen: Record<string, unknown> = { outside: await list(MANAGER), admin: await list(ADMIN) };
      await line("NULL");
      seen["no Building"] = await list(MANAGER);
      await line(`'${HODAN}'`);
      seen.his = await list(MANAGER);
      expect(seen).toEqual({ outside: [null, fartun], admin: [nimco, fartun], "no Building": [null, fartun], his: [nimco, fartun] });
    },
  },
  {
    title: "an Owner Invoice paid from the Owner's balance by a manager: he may pay as much as before, and is told the balance only when every Unit of the Owner is in his Buildings",
    async run(app: SaveRouteApp) {
      const { getOwnerBalance } = await import("@/services/owner-ledger.service");
      const balance = await getOwnerBalance(NIMCO.id, C);
      const { id } = (await ok(app.request(ADMIN, "POST", "/admin/financial/owner-invoices", { ...OWNER_DECEMBER, lines: [{ unitId: UNIT.nimco, rate: 1000 }] }), 201)).body!.data as { id: string };
      const pay = async (who: Actor, amount: number) => {
        const answer = await app.request(who, "POST", `/${mountOf(who)}/financial/owner-invoices/${id}/payments`, { amount, source: "OWNER_BALANCE" });
        const data = answer.body?.data as { id: string; amount: number; ownerBalanceAfter: number | null } | undefined;
        return { id: data?.id, told: [answer.status, data ? [data.amount, data.ownerBalanceAfter] : said(answer), answer.body?.code] };
      };
      const cancel = async (who: Actor, paymentId: string) => {
        const { data } = (await ok(app.request(who, "POST", `/${mountOf(who)}/financial/owner-invoice-payments/${paymentId}/cancel`, REASON))).body as unknown as { data: { isCancelled: boolean; ownerBalanceAfter: number | null } };
        return [data.isCancelled, data.ownerBalanceAfter];
      };
      const over = Math.round((balance + 0.01) * 100) / 100;
      const figure = [400, `Only $${balance.toFixed(2)} is available in the owner's balance`, undefined];
      const seen = async (who: Actor) => {
        const refused = (await pay(who, over)).told;
        const paid = await pay(who, balance);
        return { refused, paid: paid.told, cancelled: await cancel(who, paid.id!), after: await getOwnerBalance(NIMCO.id, C) };
      };
      const whole = { refused: figure, paid: [201, [balance, 0], undefined], cancelled: [true, 0], after: balance };
      expect(await seen(MANAGER), "every Unit in HODAN").toEqual(whole);
      await nimcoOwnsInBakara(app);
      expect(await seen(MANAGER), "a second Unit, in BAKARA").toEqual({ refused: [400, "The owner's balance is not enough for this payment", undefined], paid: [201, [balance, null], undefined], cancelled: [true, null], after: balance });
      expect(await seen(ADMIN)).toEqual(whole);
    },
  },
  {
    title: "a Unit of another Building with no rental profile, and an Owner Invoice of another Building: a manager's preview, run and draft are not stopped by the one and do not name the other",
    async run(app: SaveRouteApp) {
      await nimcoOwnsInBakara(app);
      const unit = hexId(0x1a01);
      await app.raw.$executeRawUnsafe(`DELETE FROM pm_rental_profiles WHERE unit_id = '${unit}'`);
      const ask = async (who: Actor, method: string, to: string, body?: object) => {
        const answer = await app.request(who, method, `/${who === ADMIN ? "admin" : "manager"}/financial/owner-invoices${to}`, body);
        return [answer.status, answer.status < 300 ? null : said(answer).includes(unit) ? "names the Unit" : said(answer)];
      };
      const OUTSIDE = "This owner invoice covers units outside your buildings";
      const nimco = { month: "2026-12", ownerIds: [NIMCO.id] };
      expect({
        preview: await ask(MANAGER, "GET", "/generate/preview?month=2026-12"),
        run: await ask(MANAGER, "POST", "/generate", nimco),
        draft: await ask(MANAGER, "GET", `/draft?ownerId=${NIMCO.id}&month=2026-12`),
        "the preview of the Unit's own manager": await ask(OTHER_MANAGER, "GET", "/generate/preview?month=2026-12"),
        "the admin's preview": await ask(ADMIN, "GET", "/generate/preview?month=2026-12"),
      }).toEqual({
        preview: [200, null],
        run: [201, null],
        draft: [403, OUTSIDE],
        "the preview of the Unit's own manager": [409, "names the Unit"],
        "the admin's preview": [409, "names the Unit"],
      });

      // The Owner's Unit in BAKARA is taken off her record; her Owner Invoice of September, for that Unit only, stands.
      await app.raw.$executeRawUnsafe(`UPDATE ownership SET is_deleted = true WHERE unit_id = '${unit}'`);
      const existing = async (who: Actor) =>
        ((await ok(app.request(who, "GET", `/${who === ADMIN ? "admin" : "manager"}/financial/owner-invoices/draft?ownerId=${NIMCO.id}&month=2026-09`))).body!.data as { lines: unknown[]; existingInvoice: object | null });
      const [his, all] = [await existing(MANAGER), await existing(ADMIN)];
      expect([his.lines.length, his.existingInvoice]).toEqual([1, null]);
      expect(all.existingInvoice).toMatchObject({ invoiceNumber: expect.stringMatching(/^OSC-2026-/), status: expect.any(String) });
    },
  },
  {
    title: "an Owner Invoice asked for by a manager: his Buildings are checked before anything is said of the Owner or his Owner Invoice",
    async run(app: SaveRouteApp) {
      const OUTSIDE = "This owner invoice covers units outside your buildings";
      const { invoiceNumber: number } = await nimcoOwnsInBakara(app);

      const before = await app.rows();
      const luul = { ...OWNER_DECEMBER, ownerId: LUUL.id };
      const asked = async (who: Actor, body: object) => {
        const answer = await app.request(who, "POST", `/${who === ADMIN ? "admin" : "manager"}/financial/owner-invoices`, body);
        return [answer.status, said(answer)];
      };
      const seen = {
        "an Owner of the other Building, a month not billed": await asked(MANAGER, { ...luul, lines: [{ unitId: UNIT.bakara, rate: 5 }] }),
        "the same Owner, a month billed already": await asked(MANAGER, { ...luul, month: "2026-11", lines: [{ unitId: UNIT.bakara, rate: 5 }] }),
        "the same Owner and month, with a Unit of his own Building": await asked(MANAGER, { ...luul, month: "2026-11" }),
        "the same Owner, a month not billed, with a Unit of his own Building": await asked(MANAGER, luul),
        "his own Building's Owner, billed that month for the other Building": await asked(MANAGER, SEPTEMBER),
        "the admin, a month billed already": await asked(ADMIN, SEPTEMBER),
      };
      expect(seen).toEqual({
        "an Owner of the other Building, a month not billed": [403, OUTSIDE],
        "the same Owner, a month billed already": [403, OUTSIDE],
        "the same Owner and month, with a Unit of his own Building": [403, OUTSIDE],
        "the same Owner, a month not billed, with a Unit of his own Building": [403, OUTSIDE],
        "his own Building's Owner, billed that month for the other Building": [409, "Nimco already has an owner invoice for 2026-09"],
        "the admin, a month billed already": [409, `Nimco already has owner invoice ${number} for 2026-09`],
      });
      expect(changesOf(before, await app.rows()).owner_invoice).toBeUndefined();
    },
  },
  changedBack("another amount", EXPENSE.plain, { amount: 30.25 }, { amount: 45.5 }, async (changes, app) => {
    expect(moves(changes)).toEqual([[CASH.bank, "CREDIT", 15.25]]);
    expect(await booked(app, changes)).toEqual({ EXPENSE: ["5910 -45.5", "Cash & Bank 45.5"], "EXPENSE 2": ["5910 30.25", "Cash & Bank -30.25"] });
  }),
  // A BANK account pays even what it does not hold (owner ruling, 21 Dec 2026): the move to the empty bank is saved and
  // the answer warns that it is below zero; the move to the funded bank is saved with no warning. Either way the old
  // account is credited and the new one debited, the journal is undone and posted again, and moved back all is as it was.
  ...([
    ["a bank that holds nothing", CASH.emptyBank, { code: "ACCOUNT_BELOW_ZERO", accountId: CASH.emptyBank, accountName: "Dahabshiil bank", balance: -45.5, message: "Dahabshiil bank held less than this expense. The expense is saved, and the account's balance is now -45.50." }],
    ["a bank that can pay it", CASH.fundedBank, undefined],
  ] as const).map(([which, to, warning]) => {
    const moved = changedBack(`another account, ${which}`, EXPENSE.plain, { accountId: to }, { accountId: CASH.bank }, async (changes, app, answer) => {
      expect(answer.body?.warning).toEqual(warning);
      expect(moves(changes)).toEqual([[CASH.bank, "CREDIT", 45.5], [to, "DEBIT", 45.5]]);
      expect(await booked(app, changes)).toEqual({ EXPENSE: ["5910 -45.5", "Cash & Bank 45.5"], "EXPENSE 2": ["5910 45.5", "Cash & Bank -45.5"] });
      const ledgers = changes.journal_line.added.filter((l) => l.credit === 45.5 && l.ledger_account_id !== LEDGER.bank).map((l) => l.ledger_account_id);
      expect(ledgers).toHaveLength(2); // the category's, undone, and the new bank's
    });
    if (to !== CASH.fundedBank) return moved;
    return {
      title: moved.title,
      async run(app: SaveRouteApp) {
        // 500 into the bank from the partners, in the books as well as on the account, before the move is measured.
        await ok(app.request(ADMIN, "POST", "/admin/accounting/manual-journals", { ...journal([LEDGER.fundedBank, 500], [LEDGER.capital, 500]), memo: "Partners fund the second bank" }), 201);
        await moved.run(app);
      },
    };
  }),
  // The wallet holds nothing, and a MOBILE_MONEY account pays only what it holds, like cash (owner ruling, 21 Dec 2026):
  // the same move to it is refused and nothing is written, not the expense, a statement line or a journal.
  {
    title: "an expense moved onto an empty mobile money wallet: refused, and nothing is written",
    async run(app: SaveRouteApp) {
      let answer!: Answer;
      const changes = await changesOfRun(app, async () => void (answer = await app.request(MANAGER, "PUT", `/manager/expenses/${EXPENSE.plain}`, { accountId: CASH.mobile })));
      expect([answer.status, said(answer)]).toEqual([400, "Insufficient balance in EVC wallet: a mobile money account cannot pay more than it holds (it holds 0.00, this expense needs 45.50)"]);
      expect(changes).toEqual({});
    },
  },
  changedBack("another Owner", EXPENSE.charged, { unitId: UNIT.fartun }, { unitId: UNIT.nimco }, async (changes, app) => {
    expect(changes.account_transaction).toBeUndefined();
    expect(changes.owner_ledger_transaction.changed.map(({ after }) => [after.owner_id, after.amount, after.is_deleted])).toEqual([[NIMCO.id, 80, true]]);
    expect(changes.owner_ledger_transaction.added.map((o) => [o.owner_id, o.unit_id, o.type, o.amount, o.running_balance])).toEqual([[FARTUN.id, UNIT.fartun, "OWNER_CHARGE", 80, -80]]);
    const owners = changes.journal_line.added.filter((l) => l.owner_id).map((l) => [l.owner_id, l.debit, l.credit]);
    expect(owners.sort()).toEqual([[NIMCO.id, 0, 80], [FARTUN.id, 80, 0]]);
    expect(await booked(app, changes)).toEqual({ EXPENSE: ["Cash & Bank -80", "OWNER_FUNDS_PAYABLE 80"], "EXPENSE 2": ["Cash & Bank 80", "OWNER_FUNDS_PAYABLE -80"] });
  }),
  changedBack("no longer the Owner's", EXPENSE.charged, { isOwnerChargeable: false }, { isOwnerChargeable: true }, async (changes, app) => {
    expect(changes.owner_ledger_transaction.added).toEqual([]);
    expect(await booked(app, changes)).toEqual({ EXPENSE: ["5910 80", "Cash & Bank -80"], "EXPENSE 2": ["Cash & Bank 80", "OWNER_FUNDS_PAYABLE -80"] });
  }),
  {
    title: "an expense, another title: no money moves",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, () => ok(app.request(ADMIN, "PUT", `/admin/expenses/${EXPENSE.charged}`, { title: "Roof repair, block A", description: "Two days" })));
      expect(Object.keys(changes)).toEqual(["expense"]);
      expect(changes.expense.changed[0].after).toMatchObject({ title: "Roof repair, block A", description: "Two days", amount: 80 });
    },
  },
  undone("an expense charged to an Owner, then cancelled", "expense", sender(MANAGER, "POST", "/expenses", { ...ROOF, unitId: UNIT.nimco, isOwnerChargeable: true }), 201, (id) => sender(MANAGER, "POST", `/expenses/${id}/cancel`, REASON)),
  undone("an expense cancelled, then deleted for good", "expense", sender(ADMIN, "POST", "/expenses", ROOF), 201, (id) => sender(ADMIN, "DELETE", `/expenses/${id}`, REASON), (id) => sender(ADMIN, "DELETE", `/expenses/${id}/permanent`)),
  undone("a Manual Journal, then reversed", "journal_entry", sender(ADMIN, "POST", "/accounting/manual-journals", JOURNAL), 201, (id) => sender(ADMIN, "POST", `/accounting/manual-journals/${id}/reverse`, REASON)),
  undone("an opening balance, then set to nothing", "journal_entry", sender(ADMIN, "PUT", `/accounting/ledger-accounts/${LEDGER.loans}/opening`, { amount: 500 }), 200, () => sender(ADMIN, "PUT", `/accounting/ledger-accounts/${LEDGER.loans}/opening`, { amount: 320 }), () => sender(ADMIN, "PUT", `/accounting/ledger-accounts/${LEDGER.loans}/opening`, { amount: 0 })),
  undone("the Opening Balances confirmed, then opened again", "journal_entry", sender(E_ADMIN, "POST", "/accounting/opening-balances/confirm"), 201, () => sender(E_ADMIN, "POST", "/accounting/opening-balances/reopen", REASON)),

  ...twice("an expense cancelled", ["account_transaction", 1], 200, [409, "This expense is already cancelled"], sender(ADMIN, "POST", `/expenses/${EXPENSE.charged}/cancel`, REASON), { lock: "expense", second: [409, "This expense is already cancelled"] }),
  ...twice("a Manual Journal reversed", ["account_transaction", 1], 200, [400, "This Journal Entry is already reversed"], sender(ADMIN, "POST", () => `/accounting/manual-journals/${made.journal}/reverse`, REASON), { lock: "journal_entry", second: [400, "This Journal Entry is already reversed"] }),
  ...twice("the Opening Balances confirmed", ["journal_entry", 1], 201, [400, "The Opening Balances are already confirmed. Re-open them first to change them."], sender(E_ADMIN, "POST", "/accounting/opening-balances/confirm"), { lock: "journal_entry", second: [400, "The Opening Balances are already confirmed. Re-open them first to change them."] }),
  ...twice("the Opening Balances opened again", ["journal_entry", 1], 200, [400, "The Opening Balances are not confirmed"], sender(ADMIN, "POST", "/accounting/opening-balances/reopen", REASON), { lock: "journal_entry", second: [400, "The Opening Balances are not confirmed"] }),
  ...twice("the waiting records posted", ["journal_entry", 1], 200, [200, /"posted":\{[^}]*"counts":\{\}/], sender(E_ADMIN, "POST", "/accounting/catch-up")),
  ...twice("an Invoice by hand", ["invoice", 1], 201, [409, /^An invoice for this billing period already exists \(INV-26-000001\)\.$/], sender(MANAGER, "POST", "/financial/invoices", AUGUST), { lock: "document_number_counter", second: [409, /^An invoice for this billing period already exists \(INV-26-000001\)\.$/] }),
  ...twice("the automatic run", ["invoice", 1], 201, [201, MADE_NONE], sender(ADMIN, "POST", "/financial/invoices/auto-generate"), { lock: "document_number_counter", second: [201, MADE_NONE] }),
  ...twice("the bulk run", ["invoice", 1], 201, [201, MADE_NONE], sender(ADMIN, "POST", "/financial/invoices/bulk-generate", { ...DECEMBER_RUN, selections: [{ ...DECEMBER_RUN.selections[0], utilities: [] }] }), { lock: "document_number_counter", second: [201, MADE_NONE] }),
  {
    title: "the automatic run bills a manager's own Buildings only: the lease of another waits",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const answer = await ok(app.request(OTHER_MANAGER, "POST", "/manager/financial/invoices/auto-generate", {}), 201);
      expect(answer.body?.data).toEqual({ createdCount: 0, invoiceNumbers: [] });
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    title: "the run bills only Owners the sender reaches: a manager naming the Owner of another Building, an admin another Company's, bill nobody",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      for (const [who, mount, ownerId] of [[MANAGER, "manager", LUUL.id], [ADMIN, "admin", D_OWNER.id]] as const) {
        const answer = await ok(app.request(who, "POST", `/${mount}/financial/owner-invoices/generate`, { month: "2026-12", ownerIds: [ownerId] }), 201);
        expect(answer.body?.data).toMatchObject({ created: [], skipped: [] });
      }
      expect(changesOf(before, await app.rows()).owner_invoice).toBeUndefined();
    },
  },
  ...twice("an Owner Invoice by hand", ["owner_invoice", 1], 201, [409, /^Nimco already has owner invoice OSC-2026-\d{4} for 2026-12$/], sender(MANAGER, "POST", "/financial/owner-invoices", OWNER_DECEMBER), { lock: "owner_invoice", second: [409, "Nimco already has an owner invoice for 2026-12"] }),
  // At once the two runs may share the Owners between them: each Owner Invoice is named by one answer only.
  ...twice("the Owner Invoices of a month", ["owner_invoice", 3], 201, [201, /"created":\[\]/], sender(ADMIN, "POST", "/financial/owner-invoices/generate", { month: "2026-12" }), { lock: "owner_invoice", second: [201, /"created":\[/] }),
  ...twice("an Owner Invoice cancelled", ["journal_entry", 1], 200, [409, "Owner invoice is already cancelled"], sender(ADMIN, "POST", () => `/financial/owner-invoices/${made.ownerInvoice}/cancel`, REASON)),

  ...twice("a category of one name", ["expense_category", 1], 201, [400, "A category with this name already exists for your company"], sender(ADMIN, "POST", "/expenses/categories", { name: "Painting" }), { lock: "expense_category", second: [400, "A category with this name already exists for your company"] }),

  {
    /*
     * The first is held while it posts (it waits to write journal_entry, which this test holds), and the second is sent
     * then: it has read its sign-in and has nothing left at the database, so it is waiting for the first. While both are
     * under way the books say a catch-up is running.
     */
    title: "the waiting records posted twice at once: the second waits for the first, and each is posted once",
    async run(app: SaveRouteApp) {
      type Middleware = (call: unknown, next: (call: unknown) => Promise<unknown>) => Promise<unknown>;
      const prisma = (await import("@/lib/prisma")).default as unknown as { _middlewares: { use(m: Middleware): void } };
      const calls = { started: 0, running: 0, on: true };
      prisma._middlewares.use(async (call, next) => {
        if (!calls.on) return next(call);
        calls.started++;
        calls.running++;
        try {
          return await next(call);
        } finally {
          calls.running--;
        }
      });
      const [{ schema }] = await app.raw.$queryRawUnsafe<Array<{ schema: string }>>("SELECT current_schema() AS schema");
      expect(schema).toMatch(/^save_expenses_/);
      const waitingOnLocks = async () =>
        (await app.raw.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE $1`, `%"${schema}".%`))[0].n;
      const until = async (what: string, done: () => boolean | Promise<boolean>) => {
        for (let i = 0; i < 400; i++) {
          if (await done()) return;
          await new Promise((r) => setTimeout(r, 10));
        }
        throw new Error(`${what}: not within 4 s`);
      };
      const catchUp = () => app.request(E_ADMIN, "POST", "/admin/accounting/catch-up");
      let answers: Answer[] = [];
      try {
        const changes = await changesOfRun(app, async () => {
          let first!: Promise<Answer>;
          let second!: Promise<Answer>;
          await (app.raw as unknown as { $transaction(work: (tx: SaveRouteApp["raw"]) => Promise<void>, o: object): Promise<void> }).$transaction(async (tx) => {
            await tx.$executeRawUnsafe(`LOCK TABLE "journal_entry" IN EXCLUSIVE MODE`);
            first = catchUp();
            await until("the first, held while it posts", async () => (await waitingOnLocks()) === 1);
            const seen = calls.started;
            second = catchUp();
            let still = 0;
            await until("the second, waiting for the first", () => (still = calls.started > seen && calls.running === 1 ? still + 1 : 0) >= 3);
            const settings = await app.request(E_ADMIN, "GET", "/admin/accounting/settings");
            expect([settings.status, settings.body?.data.syncing], "a catch-up is under way").toEqual([200, true]);
          }, { timeout: 30_000 });
          answers = await Promise.all([first, second]);
        });
        expect(answers.map((a) => [a.status, a.body?.data.posted.counts])).toEqual([[200, { INVOICE: 1 }], [200, {}]]);
        expect(changes.journal_entry.added.map((e) => e.source_id)).toEqual([INVOICE.freshNew]);
      } finally {
        calls.on = false;
      }
    },
  },
  {
    title: "two edits of an expense at once: one is saved, and the other is told to read it again",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("expense", [90, 70].map((amount) => () => app.request(ADMIN, "PUT", `/admin/expenses/${EXPENSE.charged}`, { amount })));
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 200, 409]);
        expect(said(race.answers.find((a) => a.status === 409)!)).toBe("The expense was changed by someone else; reload it and try again");
      });
      expect(changes.account_transaction.added).toHaveLength(1);
      expect(changes.owner_ledger_transaction.added.map((o) => o.amount)).toEqual([changes.expense.changed[0].after.amount]);
    },
  },
  {
    title: "two Manual Journals at once, each for most of what the bank holds: one is saved",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("account", [0, 1].map(() => () => app.request(ADMIN, "POST", "/admin/accounting/manual-journals", journal([LEDGER.loans, 800], [LEDGER.bank, 800]))));
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 201, 400]);
        expect(said(race.answers.find((a) => a.status === 400)!)).toBe("Insufficient balance in Main bank");
      });
      expect(moves(changes)).toEqual([[CASH.bank, "DEBIT", 800]]);
    },
  },
  {
    title: "the automatic and the bulk run at once: a month is billed once",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("document_number_counter", [() => app.request(ADMIN, "POST", "/admin/financial/invoices/auto-generate"), () => app.request(ADMIN, "POST", "/admin/financial/invoices/bulk-generate", { ...DECEMBER_RUN, selections: [{ leaseId: LEASE.company }] })]);
        expect([race.waited, ...race.answers.map((a) => a.status)]).toEqual([2, 201, 201]);
        expect(race.answers.map((a) => a.body?.data.createdCount).sort()).toEqual([0, 1]);
      });
      expect(changes.invoice.added.map((i) => [i.lease_id, i.total_amount])).toEqual([[LEASE.company, 250.5]]);
    },
  },
  {
    title: "records made at the same moment each get a number of their own",
    async run(app: SaveRouteApp) {
      const july = { ...AUGUST, dueDate: "2026-07-05", periodStartDate: "2026-07-01", periodEndDate: "2026-07-31" };
      const race = await app.atOnce("document_number_counter", [AUGUST, july].map((body) => () => app.request(ADMIN, "POST", "/admin/financial/invoices", body)));
      expect([race.waited, ...race.answers.map((a) => a.status)]).toEqual([2, 201, 201]);
      expect(race.answers.map((a) => a.body?.data.invoiceNumber).sort()).toEqual(["INV-26-000001", "INV-26-000002"]);
      const journals = await app.atOnce("books_settings", [JOURNAL, JOURNAL].map((body) => () => app.request(ADMIN, "POST", "/admin/accounting/manual-journals", body)));
      expect([journals.waited, ...journals.answers.map((a) => a.status)]).toEqual([2, 201, 201]);
      expect(journals.answers.map((a) => a.body?.data.number).sort()).toEqual([3, 4]);
    },
  },
  {
    title: "an Invoice that is partly paid, edited: what is paid stays, and the rest is owed",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, () => ok(app.request(MANAGER, "PUT", `/manager/financial/invoices/${INVOICE.part}`, { rentAmount: 380.25 })));
      expect(changes.invoice.changed[0].after).toMatchObject({ id: INVOICE.part, rent_amount: 380.25, total_amount: 380.25, paid_amount: 150.5, balance: 229.75, status: "PARTIALLY_PAID" });
      expect(changes.financial_payment).toBeUndefined();
      await ok(app.request(MANAGER, "PUT", `/manager/financial/invoices/${INVOICE.part}`, { rentAmount: 150.5 }));
      expect(figures(await app.rows())[`invoice ${INVOICE.part}`]).toBe("paid 15050, balance 0, PAID");
    },
  },
  {
    title: "a paid Invoice: its note can change, and no money moves",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, () => ok(app.request(ADMIN, "PUT", `/admin/financial/invoices/${INVOICE.paid}`, { notes: "Paid in cash" })));
      expect(changes.invoice.changed[0].after).toMatchObject({ id: INVOICE.paid, notes: "Paid in cash", paid_amount: 400, balance: 0, status: "PAID" });
      expect(changes.journal_entry).toBeUndefined();
    },
  },
  {
    title: "the delete of an Invoice marked deleted, or with no Building of its own: the first is not found, the second is refused to a manager; neither changes",
    async run(app: SaveRouteApp) {
      await app.raw.$executeRawUnsafe(`UPDATE invoice SET is_deleted = true WHERE id = '${INVOICE.cancelled}'`);
      await app.raw.$executeRawUnsafe(`UPDATE invoice SET building_id = NULL WHERE id = '${INVOICE.due}'`);
      const before = await app.rows();
      const drop = async (actor: Actor, id: string) => {
        const answer = await app.request(actor, "DELETE", `/${actor.role.toLowerCase()}/financial/invoices/${id}`);
        return [answer.status, said(answer)];
      };
      for (const actor of [ADMIN, MANAGER]) expect(await drop(actor, INVOICE.cancelled)).toEqual([404, "Invoice not found"]);
      expect(await drop(ADMIN, INVOICE.due)).toEqual([409, NOT_DELETED("T-7001")]);
      expect(await drop(MANAGER, INVOICE.due)).toEqual([403, "Building not in your assignments"]); // though its Unit is in his Building
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    title: "the deposit of a lease is billed once",
    async run(app: SaveRouteApp) {
      await ok(app.request(ADMIN, "POST", "/admin/financial/invoices", { ...AUGUST, includeSecurityDeposit: true }), 201);
      const july = { ...AUGUST, dueDate: "2026-07-05", periodStartDate: "2026-07-01", periodEndDate: "2026-07-31", includeSecurityDeposit: true };
      expect(said(await ok(app.request(ADMIN, "POST", "/admin/financial/invoices", july), 400))).toBe("Security deposit has already been invoiced for this lease (paid or still open)");
    },
  },
  {
    title: "a manager's run bills the Owners of his own Buildings",
    async run(app: SaveRouteApp) {
      for (const [manager, owners] of [[OTHER_MANAGER, [[LUUL.id, 27.5]]], [MANAGER, [[NIMCO.id, 35.5], [FARTUN.id, 24.25]]]] as const) {
        const changes = await changesOfRun(app, () => ok(app.request(manager, "POST", "/manager/financial/owner-invoices/generate", { month: "2026-12" }), 201));
        expect(changes.owner_invoice.added.map((i) => [i.owner_id, i.total_amount]).sort()).toEqual(owners.map((o) => [...o]));
      }
    },
  },
  {
    title: "an Owner Invoice cancelled: the month can be billed again, under a new number",
    async run(app: SaveRouteApp) {
      await ok(app.request(ADMIN, "POST", `/admin/financial/owner-invoices/${made.ownerInvoice}/cancel`, REASON));
      const changes = await changesOfRun(app, () => ok(app.request(ADMIN, "POST", "/admin/financial/owner-invoices", { ...OWNER_DECEMBER, month: "2026-11" }), 201));
      const old = (await app.rows()).owner_invoice.filter((i) => i.company_id === C && i.id !== changes.owner_invoice.added[0].id);
      expect(old.map((i) => i.invoice_number)).not.toContain(changes.owner_invoice.added[0].invoice_number);
    },
  },
  {
    title: "a manager cannot delete an expense for good",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      expect(said(await ok(app.request(MANAGER, "DELETE", `/manager/expenses/${EXPENSE.cancelled}/permanent`), 403))).toBe("Only an admin can delete an expense permanently");
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    title: "the start of the books: locked once something is posted, and moved earlier and back it leaves every figure where it was",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      expect(said(await ok(app.request(ADMIN, "PUT", "/admin/accounting/settings", { booksStartDate: "2025-12-01" }), 400))).toBe("The Books Start Date is locked: Journal Entries have already been posted");
      expect(changesOf(before, await app.rows())).toEqual({});
      for (const date of ["2025-12-01", "2026-01-01"]) await ok(app.request(ADMIN, "POST", "/admin/accounting/system-start/change", { date, ...REASON }));
      await ok(app.request(ADMIN, "POST", "/admin/accounting/opening-balances/confirm"), 201);
      expect(figures(await app.rows())).toEqual(figures(before));
    },
  },
];

const GROUP = new RegExp(`^\\w+ /api/v1/(admin|manager)/(${[
  "accounting/(?!payments/)",
  "expenses(/|$)",
  "financial/invoices(/(auto|bulk)-generate|/:invoiceId)?$",
  "financial/owner-invoices(/(?!:ownerInvoiceId/payments$)|$)",
].join("|")})`);
// ------------------------------------------------------------------ the reads of Owner Invoices (ADR-060)

const WRONG_ROLE: ReadAsk = { why: "a tenant is refused", actor: TENANT_USER };
const NOBODY_SIGNED_IN = { why: "nobody signed in", actor: null };
const MANAGER_ON_ADMIN = { why: "a manager is refused the admin mount", actor: MANAGER, mounts: ["admin" as const] };
const OF_BAKARA = { why: "a manager of another Building", actor: OTHER_MANAGER, mounts: ["manager" as const] };
const OF_D = [
  { why: "another Company's admin", actor: D_ADMIN, mounts: ["admin" as const] },
  { why: "another Company's manager", actor: D_MANAGER, mounts: ["manager" as const] },
];
/** The module gate stops saves only: a read passes it. */
const OF_S = [
  { why: "the admin of a Company whose Property Management is suspended", actor: S_ADMIN, mounts: ["admin" as const] },
  { why: "the manager of a Company whose Property Management is suspended", actor: S_MANAGER, mounts: ["manager" as const] },
];
const ANYONE_ELSE = [OF_BAKARA, ...OF_D, ...OF_S, MANAGER_ON_ADMIN, WRONG_ROLE, NOBODY_SIGNED_IN];
const ofOwnerInvoice = (of: keyof typeof made) => ({ params: madeId("ownerInvoiceId", of) });
/** What every read of one Owner Invoice is asked: the other Building's and the other Company's too. */
const ONE_OWNER_INVOICE = [
  { why: "an unpaid one", ...ofOwnerInvoice("ownerInvoice") },
  { why: "one paid in part", ...ofOwnerInvoice("ownerInvoicePart") },
  { why: "a cancelled one", ...ofOwnerInvoice("ownerInvoiceCancelled") },
  { why: "one of a Building this manager has not", ...ofOwnerInvoice("ownerInvoiceBakara") },
  { why: "another Company's", ...ofOwnerInvoice("ownerInvoiceForeign") },
  { why: "bad input: an id that is none", params: { ownerInvoiceId: "nonsense" } },
  ...ANYONE_ELSE.map((a) => ({ ...a, ...ofOwnerInvoice("ownerInvoice") })),
];
/** The filters the list and its totals share. */
const OWNER_INVOICE_FILTERS = [
  { why: "of one Owner", query: `ownerId=${NIMCO.id}` },
  { why: "of one month", query: "month=2026-11" },
  { why: "of an Owner of a Building this manager has not", query: `ownerId=${LUUL.id}` },
  { why: "another Company's Owner", query: `ownerId=${D_OWNER.id}` },
  { why: "bad input: a month that is none", query: "month=2026-13" },
  { why: "bad input: an Owner id that is none", query: "ownerId=nonsense" },
];
const OWNER_INVOICE_READS: ReadRouteCase[] = [
  {
    route: "GET /financial/owner-invoices",
    asks: [
      { why: "the first page" },
      ...OWNER_INVOICE_FILTERS,
      { why: "the unpaid ones", query: "status=UNPAID" },
      { why: "the ones paid in part", query: "status=PARTIALLY_PAID" },
      { why: "the cancelled ones", query: "status=CANCELLED" },
      { why: "searched by the Owner's name", query: "search=fartun" },
      { why: "searched by the name of an Owner of a Building this manager has not", query: "search=luul" },
      { why: "one a page, the second page", query: "page=2&limit=1" },
      { why: "bad input: a status that is none", query: "status=nonsense" },
      { why: "bad input: a page size over the most", query: "limit=101" },
      ...ANYONE_ELSE,
    ],
  },
  { route: "GET /financial/owner-invoices/kpis", asks: [{ why: "the totals of every one" }, ...OWNER_INVOICE_FILTERS, ...ANYONE_ELSE] },
  {
    route: "GET /financial/owner-invoices/draft",
    asks: [
      { why: "a month not billed yet", query: `ownerId=${NIMCO.id}&month=2026-12` },
      { why: "a month billed already", query: `ownerId=${NIMCO.id}&month=2026-11` },
      { why: "a month before the Owner held a Unit", query: `ownerId=${NIMCO.id}&month=2019-01` },
      { why: "an Owner of a Building this manager has not", query: `ownerId=${LUUL.id}&month=2026-12` },
      { why: "an Owner of a Building this manager has not, before he held a Unit", query: `ownerId=${LUUL.id}&month=2019-01` },
      { why: "another Company's Owner", query: `ownerId=${D_OWNER.id}&month=2026-12` },
      { why: "bad input: no month", query: `ownerId=${NIMCO.id}` },
      { why: "bad input: an Owner id that is none", query: "ownerId=nonsense&month=2026-12" },
      ...ANYONE_ELSE.map((a) => ({ ...a, query: `ownerId=${NIMCO.id}&month=2026-12` })),
    ],
  },
  {
    route: "GET /financial/owner-invoices/generate/preview",
    asks: [
      { why: "a month not billed yet", query: "month=2026-12" },
      { why: "a month billed already", query: "month=2026-11" },
      { why: "a month before any Owner held a Unit", query: "month=2019-01" },
      { why: "bad input: no month" },
      { why: "bad input: a month that is none", query: "month=2026-13" },
      ...ANYONE_ELSE.map((a) => ({ ...a, query: "month=2026-12" })),
    ],
  },
  { route: "GET /financial/owner-invoices/:ownerInvoiceId", asks: ONE_OWNER_INVOICE },
  { route: "GET /financial/owner-invoices/:ownerInvoiceId/message-context", asks: ONE_OWNER_INVOICE },
];

/**
 * The module gate, on every save: the Company with its Property Management suspended is refused by the gate itself on
 * every route of a PM mount. Where the Express mount has no such gate (/accounting, and /expenses on the manager's mount)
 * that Company is answered as another Company is.
 */
const PM_GATED = { admin: /^\S+ \/(expenses|financial\/(invoices|owner-invoices))(\/|$)/, manager: /^\S+ \/financial\/(invoices|owner-invoices)(\/|$)/ };
const ungated = (c: SaveRouteCase, foreign: string) => (c.strangers && foreign in c.strangers ? c.strangers[foreign] : ([404, "Expense not found"] as [number, string]));
const asked = cases.map((c) => ({
  ...c,
  strangers: {
    ...(PM_GATED.admin.test(c.route) ? {} : { [NO_PM_ADMIN]: ungated(c, FOREIGN_ADMIN) }),
    ...(PM_GATED.manager.test(c.route) ? {} : { [NO_PM_MANAGER]: ungated(c, FOREIGN_MANAGER) }),
    ...c.strangers,
  },
}));

const NOT_SIGNED_IN = { who: "nobody signed in", actor: null, status: 401, error: "Access denied. No token provided." };

// ------------------------------------------------------------------ the reads of expenses, as Express answered them

const NO_LOGIN: ReadAsk = { why: "nobody signed in", actor: null };
/** The asks every list shares: each sender sees their own Company's, and a manager their own Buildings'. */
const aList = (more: ReadAsk[] = []): ReadAsk[] => [
  { why: "the usual sender" },
  { why: "another Company's admin sees its own only", actor: D_ADMIN, mounts: ["admin"] },
  { why: "a manager is refused the admin mount", actor: MANAGER, mounts: ["admin"] },
  { why: "a manager of another Building sees his own only", actor: OTHER_MANAGER, mounts: ["manager"] },
  { why: "another Company's manager sees its own only", actor: D_MANAGER, mounts: ["manager"] },
  { why: "a Company without Property Management may still read", actor: S_ADMIN, mounts: ["admin"] },
  { why: "a manager of a Company without Property Management may still read", actor: S_MANAGER, mounts: ["manager"] },
  WRONG_ROLE,
  NO_LOGIN,
  ...more,
];
const oneRecord = (param: string, own: string, foreign: string, more: ReadAsk[] = []): ReadAsk[] => [
  { why: "the usual sender", params: { [param]: own } },
  { why: "another Company's record", params: { [param]: foreign } },
  { why: "bad input: an id that is not an id", params: { [param]: "not-an-id" } },
  { why: "an id nobody has", params: { [param]: NOBODY } },
  { why: "another Company's admin", actor: D_ADMIN, params: { [param]: own }, mounts: ["admin"] },
  { why: "a manager is refused the admin mount", actor: MANAGER, params: { [param]: own }, mounts: ["admin"] },
  { why: "a manager of another Building", actor: OTHER_MANAGER, params: { [param]: own }, mounts: ["manager"] },
  { why: "another Company's manager", actor: D_MANAGER, params: { [param]: own }, mounts: ["manager"] },
  { ...WRONG_ROLE, params: { [param]: own } },
  { ...NO_LOGIN, params: { [param]: own } },
  ...more,
];
const EXPENSE_READS: ReadRouteCase[] = [
  {
    route: "GET /expenses",
    asks: aList([
      { why: "the cancelled ones", query: "status=CANCELLED" },
      { why: "with the cancelled ones", query: "includeCancelled=true" },
      { why: "searched by title", query: "search=ROOF" },
      { why: "of one Building", query: `branchId=${HODAN}` },
      { why: "of a Building that is not the manager's", query: `branchId=${BAKARA}` },
      { why: "of another Company's Building", query: `branchId=${D_BUILDING}` },
      { why: "of one Unit", query: `unitId=${UNIT.nimco}` },
      { why: "of a category with none", query: `categoryId=${CATEGORY.unused}` },
      { why: "one a page, the second page", query: "skip=1&take=1" },
      { why: "bad input: words for the page", query: "skip=first&take=many" },
    ]),
  },
  { route: "GET /expenses/summary-by-category", asks: aList() },
  {
    // This read WRITES: the first time a Company opens it, the three categories the books offer are made and linked to
    // their Ledger Accounts. Here that is the Company without Property Management, whose books hold nothing yet.
    route: "GET /expenses/categories",
    writes: { expense_category: "+3", ledger_account: "+3" },
    asks: aList([{ why: "with those switched off", query: "includeInactive=true" }, { why: "searched by name", query: "search=GARDEN" }]),
  },
  { route: "GET /expenses/categories/:categoryId", asks: oneRecord("categoryId", CATEGORY.repairs, CATEGORY.foreign) },
  {
    route: "GET /expenses/:expenseId",
    asks: oneRecord("expenseId", EXPENSE.charged, EXPENSE.foreign, [
      { why: "a cancelled one", params: { expenseId: EXPENSE.cancelled } },
      { why: "one of another Building", params: { expenseId: EXPENSE.bakara } },
    ]),
  },
];

// ------------------------------------------------------------------ the reads of the books (ADR-060). The admin mount only.

const BOOKS_ANYONE_ELSE: ReadAsk[] = [
  { why: "another Company's admin", actor: D_ADMIN },
  { why: "the admin of a Company whose books hold nothing yet", actor: E_ADMIN },
  { why: "the admin of a Company whose Property Management is suspended", actor: S_ADMIN },
  { why: "a manager is refused the admin mount", actor: MANAGER },
  WRONG_ROLE,
  NO_LOGIN,
];
const PERIOD_ASKS: ReadAsk[] = [
  { why: "this month" },
  { why: "between two days", query: "from=2026-11-01&to=2026-11-30" },
  { why: "bad input: a period that starts after it ends", query: "from=2026-12-31&to=2026-01-01" },
  { why: "bad input: days that are none", query: "from=first&to=last" },
];
const AS_OF_ASKS: ReadAsk[] = [
  { why: "today" },
  { why: "at the end of a day", query: "asOf=2026-11-15" },
  { why: "before the books started", query: "asOf=2025-06-30" },
  { why: "bad input: a day that is none", query: "asOf=nonsense" },
];
const DATE_ASKS: ReadAsk[] = [
  { why: "an earlier start", query: "date=2025-12-01" },
  { why: "a later start", query: "date=2026-11-01" },
  { why: "bad input: no date" },
  { why: "bad input: a date that is none", query: "date=2026-13-45" },
  { why: "bad input: a day still to come", query: "date=2027-06-01" },
];
const ofEntry = (of: keyof typeof made) => ({ params: madeId("entryId", of) });
const ofLedger = (ledgerAccountId: string) => ({ params: { ledgerAccountId } });
const books = (route: string, asks: ReadAsk[], own: Partial<ReadAsk> = {}, others = BOOKS_ANYONE_ELSE): ReadRouteCase => ({
  route: `GET /accounting${route}`,
  mounts: ["admin"],
  asks: [...asks, ...others.map((a) => ({ ...a, ...own }))],
});
/**
 * /settings, /chart and /ledger-accounts post the records a Company still has waiting in a BACKGROUND job, which ends after
 * the answer. So the one Company with a record waiting (E) is not asked there: what the job had written by the time the
 * tables are compared would be chance. POST /accounting/catch-up, above, proves what that posting writes.
 */
const NONE_WAITING = BOOKS_ANYONE_ELSE.filter((a) => a.actor !== E_ADMIN);
/** A Company that never opened its books (here S) is given its Chart of Accounts by the read itself. */
const MAKES_THE_CHART = { books_settings: "~1", expense_category: "+3", ledger_account: "+29" };
const BOOKS_READS: ReadRouteCase[] = [
  books("/settings", [{ why: "the usual sender" }], {}, NONE_WAITING),
  books("/system-start/preview", DATE_ASKS, { query: "date=2026-02-01" }),
  books("/system-start/change-preview", DATE_ASKS, { query: "date=2026-02-01" }),
  { ...books("/chart", [{ why: "the usual sender" }], {}, NONE_WAITING), writes: MAKES_THE_CHART },
  books("/tenant-balances", [{ why: "the usual sender" }]),
  books("/tenant-receivable", [{ why: "the usual sender" }]),
  books("/split-problems", [{ why: "the usual sender" }]),
  { ...books("/ledger-accounts", [{ why: "the usual sender" }], {}, NONE_WAITING), writes: MAKES_THE_CHART },
  books("/ledger-accounts/:ledgerAccountId/history", [
    { why: "the bank's", ...ofLedger(LEDGER.bank) },
    { why: "between two days", ...ofLedger(LEDGER.bank), query: "from=2026-11-01&to=2026-11-20" },
    { why: "an account with nothing in it", ...ofLedger(LEDGER.custom) },
    { why: "another Company's account", ...ofLedger(LEDGER.foreignBank) },
    { why: "bad input: an id that is none", ...ofLedger("nonsense") },
    { why: "bad input: days that are none", ...ofLedger(LEDGER.bank), query: "from=first&to=last" },
  ], ofLedger(LEDGER.bank)),
  books("/journal-entries/:entryId", [
    { why: "a Manual Journal", ...ofEntry("journal") },
    { why: "the entry of an expense", ...ofEntry("expenseEntry") },
    { why: "another Company's entry", ...ofEntry("foreignJournal") },
    { why: "bad input: an id that is none", params: { entryId: "nonsense" } },
  ], ofEntry("journal")),
  books("/manual-journals", [
    { why: "the first page" },
    { why: "one a page, the second page", query: "skip=1&take=1" },
    { why: "bad input: words for the page", query: "skip=first&take=many" },
  ]),
  { ...books("/opening-balances", [{ why: "the usual sender" }]), writes: MAKES_THE_CHART },
  books("/reports/balance-sheet", AS_OF_ASKS),
  books("/reports/profit-and-loss", [...PERIOD_ASKS, { why: "beside the period before", query: "from=2026-11-01&to=2026-11-30&compare=1" }]),
  books("/reports/expenses", [
    ...PERIOD_ASKS,
    { why: "of one Building", query: `from=2026-11-01&to=2026-11-30&buildingId=${HODAN}` },
    { why: "another Company's Building", query: `from=2026-11-01&to=2026-11-30&buildingId=${D_BUILDING}` },
    { why: "bad input: a Building id that is none", query: "from=2026-11-01&to=2026-11-30&buildingId=nonsense" },
  ]),
  books("/reports/trial-balance", AS_OF_ASKS),
  books("/reports/health-check", [{ why: "the usual sender" }]),
];

/** The group's reads that left Express before ADR-060 (#222): their Express answers are recorded already. */
const PROVED = "Proved against its own Express recording in src/gateway/invoices-handover.test.ts.";
const INVOICE_READS = Object.fromEntries(["admin", "manager"].flatMap((m) => ["", "/:invoiceId"].map((p) => [`GET /api/v1/${m}/financial/invoices${p}`, PROVED])));

proveSaveRoutes({
  name: "expenses",
  group: GROUP,
  mounts: {
    admin: { actor: ADMIN, strangers: [{ who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: "Expense not found" }, { who: NO_PM_ADMIN, actor: S_ADMIN, ...MODULE_DISABLED }, { who: "a manager", actor: MANAGER, status: 403, error: "Access denied. Insufficient permissions." }, NOT_SIGNED_IN] },
    manager: { actor: MANAGER, strangers: [{ who: FOREIGN_MANAGER, actor: D_MANAGER, status: 404, error: "Expense not found" }, { who: NO_PM_MANAGER, actor: S_MANAGER, ...MODULE_DISABLED }, { who: OTHER_BUILDING, actor: OTHER_MANAGER, status: 403, error: "Building not in your assignments" }, { who: "a tenant", actor: TENANT_USER, status: 403, error: "Access denied. Insufficient permissions." }] },
  },
  seed,
  cases: asked,
  also,
  // One recording for the group: the reads of expenses (lane 2) and of Owner Invoices (lane 1), each recorded on Express.
  reads: { recording: path.join(__dirname, "__recordings__", "expense-reads.json"), cases: [...EXPENSE_READS, ...OWNER_INVOICE_READS, ...BOOKS_READS], named: INVOICE_READS },
  named: { "DELETE /api/v1/manager/expenses/:expenseId/permanent": "Always refused to a manager; the refusal is proved in `also`." },
});
