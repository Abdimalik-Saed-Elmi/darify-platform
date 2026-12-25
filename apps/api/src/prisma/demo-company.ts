/**
 * Demo Company "Hamar Homes": three Buildings, forty-two Units, six
 * Owners, thirty-two Tenants, five staff and three months of history, built entirely through
 * the services the app's screens use — so its books are exactly what real use
 * produces (ticket 16).
 *
 * Each step mirrors one screen's controller: the record is saved and the same
 * service functions post its Cash & Bank movement, Owner Ledger, stock and
 * Journal Entry. Only plain set-up records that no service builds (Company,
 * logins, Buildings, Units, Tenants, Employees, categories) are created
 * directly, as their controllers do.
 *
 * `seedDemoCompany({ client })` works with any Prisma client: the real one
 * (scripts/seed-demo-company.ts) or the in-memory test fake. Some services
 * always use the app's global `@/lib/prisma` client, so that client must point
 * at the same database as `client` (in the CLI it is the same client; the
 * balanced-books test mocks `@/lib/prisma` with the fake).
 *
 * Dates: the Books Start Date is the 1st of the month three months before
 * `today`; the history fills those three whole months. Every phone number is
 * DEMO_PHONE. Every login (admin ahmed@gmail.com, managers, Owners, three
 * Tenants) has the password DEMO_PASSWORD.
 */
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { withAddedCompanyId } from "@/lib/added-company-id";
import { setBooksStartDate } from "@/services/books/accounting.service";
import { linkExpenseCategory } from "@/services/books/books.service";
import { postCashAndBankOpening, postTransfer } from "@/services/books/event-postings.service";
import { syncExpenseMoney } from "@/services/financial/expense-money.service";
import { disburseSalaryAdvance, paySalaryLine, recoverSalaryAdvances } from "@/services/hrm/payroll-money.service";
import { confirmOpeningBalances } from "@/services/books/opening-balances.service";
import { recordOwnerPayout, recordOwnerTopUp } from "@/services/financial/owner-money.service";
import { recordPaymentInBooks, syncInvoiceBooks } from "@/services/financial/rent-postings.service";
import { computeInvoiceStatus, generateInvoiceNumber, generateReceiptNumber } from "@/services/financial/account-ledger.service";
import {
  postCashAndBank,
  postOpeningBalance,
  withCashAndBankTransaction,
  type TransactionRunner,
} from "@/services/financial/cash-and-bank-posting.service";
import { CASH_AND_BANK_REFERENCE, planPaymentEntries } from "@/services/financial/cash-and-bank-rules";
import { chargesToPaymentFields } from "@/services/financial/charges";
import { findExistingInvoiceForPeriod } from "@/services/financial/invoice.service";
import { afterPaymentCommitted, resolveNewPaymentAllocation } from "@/services/financial/payment-allocation.service";
import { resolveInvoiceAmounts } from "@/services/financial/security-deposit-invoice.service";
import { computePayrollLine, findActiveSalaryStructure, getLumpSumAdvanceDeduction } from "@/services/hrm/payroll.service";
import { runCreateLeaseTransaction } from "@/services/lease.service";
import { getOwnerBalance } from "@/services/owner-ledger.service";
import { createOwnerInvoice, draftOwnerInvoice, recordOwnerInvoicePayment } from "@/services/owner-invoice/owner-invoice.service";
import { createOwnershipRecord } from "@/services/ownership-creation.service";
import { createRentalProfile, pickRentalValues } from "@/business/pm/rental-profile/rental-profile.service";
import { calendarMonthKey } from "@/services/report/billing-month-attribution";
import { companyTimeZone } from "@/platform/company-time-zone";
import { syncSchedulesFromInvoices } from "@/services/rent-schedule.service";
import { ensureSaleCounter } from "@/services/shop/sale-number.service";
import { recordShopAccountPayment, voidShopSale } from "@/services/shop/shop-account.service";
import { recordShopSale } from "@/services/shop/shop-sale.service";
import { planOpeningBatch, planStockIn } from "@/services/stock/stock-rules";
import { adjustStock, openStock, stockIn, withStockTransaction } from "@/services/stock/stock.service";
import { recordSupplyUsage } from "@/services/stock/supply-usage.service";
import { resolveItemUnits, seedUnitsOfMeasure } from "@/services/stock/units-of-measure.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { createSupplier } from "@/services/supplier/supplier.service";
import { createBulkUtilityBillTx, recordBulkUtilityBillPaymentTx } from "@/services/utility/bulk-utility-bill.service";
import { attachPendingUtilityCharges, prepareUtilityCharge, type PreparedUtilityCharge } from "@/services/utility/utility-charge.service";
import { addChargesToInvoice, type UtilityChargeType } from "@/services/utility/utility-charge-rules";
import { leaseCreateSchema } from "@/validation/admin/lease/LeaseValidation";
import { createFeeSettingsUnderMandate } from "@/business/pm/mandate/mandate.service";
import { demoPhone } from "./demo-seed-guard";

/** Every demo phone number: the setting DEMO_SEED_PHONE, or a placeholder. */
export const DEMO_PHONE = demoPhone();
/** The same number without Somalia's code: the EVC Plus account, and where to pay. */
const EVC_NUMBER = DEMO_PHONE.replace(/^\+252/, "");
export const DEMO_COMPANY_NAME = "Hamar Homes";
export const DEMO_COMPANY_EMAIL = "info@hamarhomes.test";
export const DEMO_ADMIN_EMAIL = "ahmed@gmail.com";
/** Every demo login (admin, managers, Owners, Tenants) uses this password. */
export const DEMO_PASSWORD = "12345678";

export type DemoClient = Prisma.TransactionClient & TransactionRunner;

export type DemoMonthEnd = { companyId: string; month: 1 | 2 | 3; monthEnd: Date; label: string };

export type DemoSummary = {
  companyId: string;
  adminEmail: string;
  password: string;
  managerEmails: string[];
  ownerEmails: string[];
  tenantEmails: string[];
  booksStartDate: string;
  months: string[];
};

type Ref = { id: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Calendar of the demo: month 0 is the month before the Books Start Date, 1–3 the history. */
function demoCalendar(today: Date) {
  const y = today.getUTCFullYear();
  const m0 = today.getUTCMonth() - 4; // month 0 (may be negative: Date.UTC normalises)
  const at = (month: number, day: number, hour = 9) => new Date(Date.UTC(y, m0 + month, day, hour, 0, 0));
  const start = (month: number) => new Date(Date.UTC(y, m0 + month, 1));
  const end = (month: number) => new Date(Date.UTC(y, m0 + month + 1, 0));
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const key = (month: number) => ymd(start(month)).slice(0, 7);
  /** The last moment of a month (UTC), for month-end reports. */
  const monthEnd = (month: number) => new Date(Date.UTC(y, m0 + month + 1, 0, 20, 59, 59));
  const label = (month: number) =>
    start(month).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  return { at, start, end, ymd, key, monthEnd, label };
}

// ------------------------------------------------------------------ the demo

type BuildingKey = "hodan" | "bakara" | "waberi";
type UnitTypeKey = "2+1" | "3+1" | "4+1" | "Shop";
type UnitSpec = { building: BuildingKey; unitNumber: string; floor: number; type: UnitTypeKey; rent: number; owner: number | null };

const floor = (building: BuildingKey, floorNumber: number, numbers: string[], type: UnitTypeKey, rent: (i: number) => number, owner: (i: number) => number | null): UnitSpec[] =>
  numbers.map((unitNumber, i) => ({ building, unitNumber, floor: floorNumber, type, rent: rent(i), owner: owner(i) }));

/** Forty Units in three Buildings (two more, Waberi Heights 305-306, are added after the history). `owner` indexes OWNERS; null = the Company's own Unit. */
const UNITS: UnitSpec[] = [
  // Hodan Towers: four floors of four flats, penthouses on top.
  ...floor("hodan", 1, ["101", "102", "103", "104"], "2+1", (i) => (i < 2 ? 350 : 360), () => 0),
  ...floor("hodan", 2, ["201", "202", "203", "204"], "3+1", (i) => (i < 2 ? 450 : 460), () => 0),
  ...floor("hodan", 3, ["301", "302", "303", "304"], "3+1", () => 480, () => 0),
  ...floor("hodan", 4, ["401", "402", "403", "404"], "4+1", () => 650, () => 1),
  // Bakara Plaza: shops on the ground floor, flats above.
  ...floor("bakara", 0, ["G01", "G02", "G03", "G04"], "Shop", (i) => (i < 2 ? 500 : 550), (i) => (i < 2 ? 5 : null)),
  ...floor("bakara", 1, ["101", "102", "103", "104"], "2+1", () => 420, () => 2),
  ...floor("bakara", 2, ["201", "202", "203", "204"], "3+1", () => 460, () => 4),
  // Waberi Heights: family flats.
  ...floor("waberi", 1, ["101", "102", "103", "104"], "2+1", () => 320, () => 0),
  ...floor("waberi", 2, ["201", "202", "203", "204"], "3+1", () => 400, (i) => (i < 2 ? 1 : 3)),
  ...floor("waberi", 3, ["301", "302", "303", "304"], "4+1", () => 550, () => 3),
];

const OWNERS = [
  { name: "Abdirahman Warsame Ali", email: "abdirahman.owner@hamarhomes.test", fee: { type: "PERCENTAGE", value: 10 } },
  { name: "Fadumo Ali Nur", email: "fadumo.owner@hamarhomes.test", fee: { type: "PERCENTAGE", value: 8 } },
  { name: "Mohamed Hassan Abdi", email: "mohamed.owner@hamarhomes.test", fee: { type: "FIXED", value: 25 } },
  { name: "Khadija Abdullahi Farah", email: "khadija.owner@hamarhomes.test", fee: { type: "PERCENTAGE", value: 10 } },
  { name: "Abdikarim Yusuf Hersi", email: "abdikarim.owner@hamarhomes.test", fee: { type: "PERCENTAGE", value: 9 } },
  { name: "Nimco Abdi Warsame", email: "nimco.owner@hamarhomes.test", fee: { type: "PERCENTAGE", value: 12 } },
] as const;

/**
 * Thirty-two Tenants (eight Units stay vacant). `paid[m]`: share of month m's
 * Invoice paid that month (1 = in full, 0 = not paid). `catchUp`: an earlier
 * balance paid in full the next month. `login`: a Tenant portal login.
 */
const TENANTS: Array<{
  name: string;
  gender: "Male" | "Female";
  occupation: string;
  unit: string; // "hodan-101"
  fromMonth: 1 | 2;
  via: "evc" | "cash" | "salaam" | "premier";
  paid: Record<number, number>;
  catchUp?: number;
  login?: string;
}> = [
  { name: "Hodan Abdi Farah", gender: "Female", occupation: "Teacher", unit: "hodan-101", fromMonth: 1, via: "evc", paid: { 1: 1, 2: 1, 3: 1 }, login: "hodan.tenant@hamarhomes.test" },
  { name: "Yusuf Omar Mohamud", gender: "Male", occupation: "Network engineer", unit: "hodan-102", fromMonth: 1, via: "evc", paid: { 1: 1, 2: 1, 3: 0.6 }, login: "yusuf.tenant@hamarhomes.test" },
  { name: "Asha Ahmed Jama", gender: "Female", occupation: "Nurse", unit: "hodan-201", fromMonth: 1, via: "salaam", paid: { 1: 1, 2: 1, 3: 0 }, login: "asha.tenant@hamarhomes.test" },
  { name: "Abdullahi Ismail Aden", gender: "Male", occupation: "Businessman", unit: "hodan-202", fromMonth: 1, via: "cash", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Sahra Mohamed Osman", gender: "Female", occupation: "Accountant", unit: "hodan-301", fromMonth: 1, via: "salaam", paid: { 1: 1, 2: 0.5, 3: 1 }, catchUp: 3 },
  { name: "Bashir Mohamed Yusuf", gender: "Male", occupation: "Electronics trader", unit: "bakara-G01", fromMonth: 1, via: "premier", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Hawa Abdullahi Hussein", gender: "Female", occupation: "Cosmetics trader", unit: "bakara-G02", fromMonth: 1, via: "premier", paid: { 1: 1, 2: 1, 3: 0 } },
  { name: "Liban Ahmed Egal", gender: "Male", occupation: "Software developer", unit: "bakara-101", fromMonth: 1, via: "evc", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Ifrah Osman Dahir", gender: "Female", occupation: "Lecturer", unit: "bakara-201", fromMonth: 2, via: "cash", paid: { 2: 1, 3: 0.4 } },
  { name: "Mustafe Abdi Nur", gender: "Male", occupation: "Pharmacist", unit: "hodan-103", fromMonth: 1, via: "evc", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Fartun Ali Mohamed", gender: "Female", occupation: "Midwife", unit: "hodan-104", fromMonth: 1, via: "salaam", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Abdiweli Hassan Farah", gender: "Male", occupation: "Civil engineer", unit: "hodan-203", fromMonth: 1, via: "premier", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Najma Yusuf Ahmed", gender: "Female", occupation: "Bank officer", unit: "hodan-204", fromMonth: 1, via: "evc", paid: { 1: 1, 2: 1, 3: 0.5 } },
  { name: "Abdirashid Omar Warsame", gender: "Male", occupation: "Transport business", unit: "hodan-302", fromMonth: 1, via: "cash", paid: { 1: 1, 2: 0, 3: 1 }, catchUp: 3 },
  { name: "Sagal Ibrahim Ali", gender: "Female", occupation: "Journalist", unit: "hodan-303", fromMonth: 2, via: "evc", paid: { 2: 1, 3: 1 } },
  { name: "Mahad Abdullahi Jama", gender: "Male", occupation: "NGO programme manager", unit: "hodan-401", fromMonth: 1, via: "premier", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Ubah Mohamed Hirsi", gender: "Female", occupation: "Doctor", unit: "hodan-402", fromMonth: 1, via: "salaam", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Guled Ahmed Hussein", gender: "Male", occupation: "Telecom engineer", unit: "hodan-403", fromMonth: 1, via: "evc", paid: { 1: 1, 2: 1, 3: 0 } },
  { name: "Ayaan Abdi Mohamud", gender: "Female", occupation: "Clothing shop owner", unit: "bakara-G03", fromMonth: 1, via: "cash", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Abdikadir Osman Ali", gender: "Male", occupation: "Mobile phone shop owner", unit: "bakara-G04", fromMonth: 1, via: "premier", paid: { 1: 1, 2: 0.5, 3: 0 } },
  { name: "Hamdi Farah Yusuf", gender: "Female", occupation: "Bank teller", unit: "bakara-102", fromMonth: 1, via: "evc", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Said Mohamed Abdille", gender: "Male", occupation: "Driver", unit: "bakara-103", fromMonth: 1, via: "cash", paid: { 1: 1, 2: 1, 3: 0.5 } },
  { name: "Muna Hassan Ali", gender: "Female", occupation: "Shopkeeper", unit: "bakara-202", fromMonth: 2, via: "evc", paid: { 2: 1, 3: 1 } },
  { name: "Abdinasir Ahmed Elmi", gender: "Male", occupation: "Logistics officer", unit: "bakara-203", fromMonth: 1, via: "salaam", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Zamzam Abdullahi Omar", gender: "Female", occupation: "Nurse", unit: "waberi-101", fromMonth: 1, via: "evc", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Mohamud Ali Hassan", gender: "Male", occupation: "University lecturer", unit: "waberi-102", fromMonth: 1, via: "premier", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Deeqa Ismail Farah", gender: "Female", occupation: "Pharmacist", unit: "waberi-103", fromMonth: 1, via: "evc", paid: { 1: 1, 2: 1, 3: 0.6 } },
  { name: "Hassan Yusuf Mohamed", gender: "Male", occupation: "Electrician", unit: "waberi-104", fromMonth: 1, via: "cash", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Khadra Ahmed Abdi", gender: "Female", occupation: "Tailor", unit: "waberi-201", fromMonth: 1, via: "cash", paid: { 1: 1, 2: 0.5, 3: 1 }, catchUp: 3 },
  { name: "Ilyas Mohamed Nur", gender: "Male", occupation: "Accountant", unit: "waberi-202", fromMonth: 2, via: "salaam", paid: { 2: 1, 3: 1 } },
  { name: "Rahma Abdirahman Ali", gender: "Female", occupation: "Teacher", unit: "waberi-301", fromMonth: 1, via: "evc", paid: { 1: 1, 2: 1, 3: 1 } },
  { name: "Omar Abdi Hussein", gender: "Male", occupation: "Building contractor", unit: "waberi-302", fromMonth: 1, via: "premier", paid: { 1: 1, 2: 1, 3: 0 } },
];

/** Monthly usage per Unit (kWh, m³). Shops have no water meter. */
const usageFor = (i: number, month: number) => ({
  ELECTRICITY: 140 + (i % 12) * 18 + month * 7,
  WATER: 7 + (i % 4) + month,
});

/** Staff on payroll. `login` + `buildings`: a Building Manager login scoped to those Buildings. */
const STAFF: Array<{ name: string; code: string; basic: number; transport: boolean; login?: string; buildings?: BuildingKey[] }> = [
  { name: "Hassan Abdi Warsame", code: "HH-001", basic: 450, transport: true, login: "hassan.manager@hamarhomes.test", buildings: ["hodan", "waberi"] },
  { name: "Sahra Mohamed Ali", code: "HH-002", basic: 350, transport: true, login: "sahra.manager@hamarhomes.test", buildings: ["bakara"] },
  { name: "Ali Farah Jama", code: "HH-003", basic: 200, transport: false },
  { name: "Maryan Abdi Yusuf", code: "HH-004", basic: 300, transport: true },
  { name: "Abdiqani Nur Mohamed", code: "HH-005", basic: 180, transport: false },
];

export async function seedDemoCompany(options: {
  client: DemoClient;
  today?: Date;
  onMonthEnd?: (info: DemoMonthEnd) => Promise<void>;
  log?: (message: string) => void;
}): Promise<DemoSummary> {
  registerBooksModulePorts(); // the Opening Balances and the health check read stock and shop through the books' ports
  const db = options.client;
  const log = options.log ?? (() => {});
  const cal = demoCalendar(options.today ?? new Date());
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCashAndBankTransaction(work, { client: db });
  const runStock = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withStockTransaction(work, { client: db });

  const existing = await db.company.findFirst({ where: { email: DEMO_COMPANY_EMAIL } });
  if (existing) throw new Error(`${DEMO_COMPANY_NAME} already exists (company ${existing.id}); nothing was changed`);
  const loginEmails = [DEMO_ADMIN_EMAIL, ...STAFF.flatMap((s) => (s.login ? [s.login] : [])), ...OWNERS.map((o) => o.email), ...TENANTS.flatMap((t) => (t.login ? [t.login] : []))];
  const taken = await db.user.findMany({ where: { email: { in: loginEmails } }, select: { email: true } });
  if (taken.length) throw new Error(`These logins already exist: ${taken.map((u) => u.email).join(", ")}; nothing was changed`);

  // ---------------------------------------------------------------- Company
  log(`Creating ${DEMO_COMPANY_NAME}`);
  const company = await db.company.create({
    data: {
      name: DEMO_COMPANY_NAME,
      code: "HH",
      phone: DEMO_PHONE,
      email: DEMO_COMPANY_EMAIL,
      country: "Somalia",
      city: "Mogadishu",
      address: "Maka Al-Mukarama Road, Hodan, Mogadishu",
      currency: "USD",
      timezone: "Africa/Mogadishu",
      maxBuildings: 5,
      primaryColor: "#0E7490",
    },
  });
  const C = company.id;
  // An active Membership, so the demo is not read-only: the Enterprise Plan
  // (from `npm run db:seed`), else the highest active Plan, else a free "Demo" Plan.
  const plan =
    (await db.subscriptionPlan.findFirst({ where: { name: "Enterprise", isActive: true, isDeleted: false } })) ??
    (await db.subscriptionPlan.findFirst({ where: { isActive: true, isDeleted: false }, orderBy: { sortOrder: "desc" } })) ??
    (await db.subscriptionPlan.create({
      data: { name: "Demo", monthlyPrice: 0, setupPrice: 0, pricePerExtraBuilding: 0, maxBuildings: 5, maxUnits: -1, maxStaffUsers: -1, currentVersion: 1, sortOrder: 99 },
    }));
  // A priced plan always has a version behind it (item 2): the membership below is pinned to it, so
  // a later price change leaves this company paying what it joined on.
  const planVersion =
    (await db.subscriptionPlanVersion.findFirst({ where: { planId: plan.id }, orderBy: { version: "desc" } })) ??
    (await db.subscriptionPlanVersion.create({
      data: {
        planId: plan.id,
        version: plan.currentVersion ?? 1,
        monthlyPrice: plan.monthlyPrice,
        setupPrice: plan.setupPrice,
        pricePerExtraBuilding: plan.pricePerExtraBuilding ?? 0,
        maxBuildings: plan.maxBuildings,
        maxStaffUsers: plan.maxStaffUsers,
        effectiveFrom: new Date(),
        reason: "The demo's own price list",
      },
    }));
  const endDate = new Date(cal.at(4, 1));
  endDate.setUTCFullYear(endDate.getUTCFullYear() + 1);
  const membership = await db.companyMembership.create({
    data: { companyId: C, planId: plan.id, planVersionId: planVersion.id, startDate: cal.start(0), endDate, status: "ACTIVE" },
  });
  await db.company.update({ where: { id: C }, data: { currentPlanId: plan.id, currentMembershipId: membership.id } });
  log(`  Plan: ${plan.name}`);
  await db.companySettings.create({
    data: { companyId: C, invoiceDueDay: 5, rentReminderDays: [7, 3, 1], leaseExpiryReminderDays: [60, 30, 7] },
  });

  const admin = await db.user.create({
    data: {
      email: DEMO_ADMIN_EMAIL,
      password: await bcrypt.hash(DEMO_PASSWORD, 10),
      name: "Ahmed",
      role: "ADMIN",
      phone: DEMO_PHONE,
      companyId: C,
    },
  });
  const A = admin.id;
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const owners: Array<{ id: string; name: string }> = [];
  for (const o of OWNERS) {
    const u = await db.user.create({
      data: { email: o.email, password: passwordHash, name: o.name, role: "PROPERTY_OWNER", phone: DEMO_PHONE, companyId: C },
    });
    owners.push({ id: u.id, name: o.name });
  }

  // ---------------------------------------------------------- Books Start Date
  const S = cal.start(1);
  await setBooksStartDate(C, cal.ymd(S));
  log(`  Books Start Date ${cal.ymd(S)}`);

  // ----------------------------------------------------- Cash & Bank Accounts
  const openingDate = cal.at(0, 28);
  const accountSpecs = [
    { key: "salaam", name: "Salaam Bank", code: "SALAAM", type: "BANK", bankName: "Salaam Somali Bank", accountNumber: "0012-458-7731", opening: 15000 },
    { key: "premier", name: "Premier Bank", code: "PREMIER", type: "BANK", bankName: "Premier Bank", accountNumber: "2201-339-0045", opening: 8000 },
    { key: "cash", name: "Cash box", code: "CASH", type: "CASH", bankName: null, accountNumber: null, opening: 1500 },
    { key: "evc", name: "EVC Plus", code: "EVC", type: "MOBILE_MONEY", bankName: null, accountNumber: EVC_NUMBER, opening: 2000 },
  ] as const;
  const acc = {} as Record<(typeof accountSpecs)[number]["key"], string>;
  for (const spec of accountSpecs) {
    // As the Cash & Bank screen does: the account, its Opening Balance, its Ledger Account.
    acc[spec.key] = await run(async (tx) => {
      const account = await tx.account.create({
        data: {
          companyId: C,
          name: spec.name,
          code: spec.code,
          type: spec.type,
          bankName: spec.bankName,
          accountNumber: spec.accountNumber,
        },
      });
      const opened = await postOpeningBalance(tx, { companyId: C, accountId: account.id, openingBalance: spec.opening, openingDate });
      await postCashAndBankOpening(tx, {
        companyId: C,
        accountId: account.id,
        accountName: spec.name,
        amount: opened.balance,
        openingDate,
        recordedById: A,
      });
      return account.id;
    });
  }
  const method = {
    cash: (await db.paymentMethod.create({ data: { companyId: C, name: "Cash" } })).id,
    evc: (await db.paymentMethod.create({ data: { companyId: C, name: "EVC Plus", description: "Hormuud mobile money" } })).id,
    bank: (await db.paymentMethod.create({ data: { companyId: C, name: "Bank transfer" } })).id,
  };
  const viaAccount = { evc: acc.evc, cash: acc.cash, salaam: acc.salaam, premier: acc.premier };
  const viaMethod = { evc: method.evc, cash: method.cash, salaam: method.bank, premier: method.bank };

  // ---------------------------------------------------------------- Suppliers
  const supplier = {
    beco: (await createSupplier(C, { name: "BECO", phone: DEMO_PHONE, notes: "Electricity supplier" })).id,
    water: (await createSupplier(C, { name: "Mogadishu Water Agency", phone: DEMO_PHONE })).id,
    waste: (await createSupplier(C, { name: "Banadir Waste Services", phone: DEMO_PHONE })).id,
    hardware: (await createSupplier(C, { name: "Bakaara Hardware Store", phone: DEMO_PHONE })).id,
    wholesale: (await createSupplier(C, { name: "Xamar Wholesale Foods", phone: DEMO_PHONE })).id,
  };

  // ------------------------------------------------- In-house Utility Providers
  const provider = {
    ELECTRICITY: await db.utilityCompany.create({
      data: { name: "Hamar Homes Electricity", type: "ELECTRICITY", phone: DEMO_PHONE, unitLabel: "kWh", isOwnCompanyUtility: true, ratePerUnit: 0.4, buyingRate: 0.3, supplierId: supplier.beco, assignedBuildingIds: [], parentCompanyId: C, paymentInstructions: `Pay with your rent via EVC Plus ${EVC_NUMBER}.` },
    }),
    WATER: await db.utilityCompany.create({
      data: { name: "Hamar Homes Water", type: "WATER", phone: DEMO_PHONE, unitLabel: "m³", isOwnCompanyUtility: true, ratePerUnit: 1.5, buyingRate: 1, supplierId: supplier.water, assignedBuildingIds: [], parentCompanyId: C },
    }),
    WASTE: await db.utilityCompany.create({
      data: { name: "Hamar Homes Waste Collection", type: "WASTE", phone: DEMO_PHONE, unitLabel: "month", isOwnCompanyUtility: true, fixedAmount: 5, buyingRate: 40, supplierId: supplier.waste, assignedBuildingIds: [], parentCompanyId: C },
    }),
  };

  // ------------------------------------------------- Expense Categories
  const category = {} as Record<"security" | "cleaning" | "fuel" | "repairs" | "office", string>;
  for (const [key, name] of [
    ["security", "Security"],
    ["cleaning", "Cleaning"],
    ["fuel", "Generator Fuel"],
    ["repairs", "Repairs & Maintenance"],
    ["office", "Office"],
  ] as const) {
    category[key] = await run(async (tx) => {
      const existingCategory = await tx.expenseCategory.findFirst({ where: { companyId: C, name } });
      if (existingCategory) return existingCategory.id;
      const created = await tx.expenseCategory.create({ data: { companyId: C, name } });
      await linkExpenseCategory(tx, C, created);
      return created.id;
    });
  }

  // ---------------------------------------------------- Buildings and Units
  const unitTypes = {
    "2+1": await db.unitType.create({ data: { companyId: C, name: "2+1", rooms: 2, bathrooms: 1, kitchens: 1, unitSizeSm: 85, serviceChargeRate: 20 } }),
    "3+1": await db.unitType.create({ data: { companyId: C, name: "3+1", rooms: 3, bathrooms: 2, kitchens: 1, unitSizeSm: 120, serviceChargeRate: 30 } }),
    "4+1": await db.unitType.create({ data: { companyId: C, name: "4+1", rooms: 4, bathrooms: 3, kitchens: 1, unitSizeSm: 165, serviceChargeRate: 40 } }),
    Shop: await db.unitType.create({ data: { companyId: C, name: "Shop", rooms: 1, bathrooms: 0, kitchens: 0, unitSizeSm: 40, serviceChargeRate: 15 } }),
  };
  const buildings = {
    hodan: await db.building.create({
      data: { companyId: C, name: "Hodan Towers", code: "HT", buildingKind: "RESIDENTIAL", location: "Hodan, Mogadishu", address: "Maka Al-Mukarama Road, Hodan", streetAddress: "Maka Al-Mukarama Road", city: "Mogadishu", state: "Banadir", country: "Somalia", phone: DEMO_PHONE, managerPhone: DEMO_PHONE, propertyManager: "Hassan Abdi Warsame", floors: 4, totalUnits: 16, yearBuilt: 2019, parkingSpaces: 12, amenities: ["24/7 security", "Generator backup", "Water tank", "Lift"], isHeadOffice: true },
    }),
    bakara: await db.building.create({
      data: { companyId: C, name: "Bakara Plaza", code: "BP", buildingKind: "MIXED_USE", location: "Hawl Wadaag, Mogadishu", address: "Bakaara Market, Hawl Wadaag", streetAddress: "Bakaara Market", city: "Mogadishu", state: "Banadir", country: "Somalia", phone: DEMO_PHONE, managerPhone: DEMO_PHONE, propertyManager: "Sahra Mohamed Ali", floors: 3, totalUnits: 12, yearBuilt: 2021, parkingSpaces: 6, amenities: ["Generator backup", "CCTV", "Loading bay"] },
    }),
    waberi: await db.building.create({
      data: { companyId: C, name: "Waberi Heights", code: "WH", buildingKind: "RESIDENTIAL", location: "Waberi, Mogadishu", address: "Airport Road, Waberi", streetAddress: "Airport Road", city: "Mogadishu", state: "Banadir", country: "Somalia", phone: DEMO_PHONE, managerPhone: DEMO_PHONE, propertyManager: "Hassan Abdi Warsame", floors: 3, totalUnits: 12, yearBuilt: 2023, parkingSpaces: 10, amenities: ["24/7 security", "Solar power", "Children's playground", "Water tank"] },
    }),
  };
  const units = new Map<string, { id: string; spec: UnitSpec; index: number }>();
  for (const [index, spec] of UNITS.entries()) {
    const t = unitTypes[spec.type];
    const b = buildings[spec.building];
    const unit = await db.unit.create({
      data: {
        companyId: C,
        buildingId: b.id,
        unitNumber: spec.unitNumber,
        floorNumber: spec.floor,
        unitType: t.name,
        unitTypeId: t.id,
        sizeSqm: t.unitSizeSm,
        rooms: t.rooms,
        bathrooms: t.bathrooms,
        kitchens: t.kitchens,
        monthlyRent: spec.rent,
        annualRent: spec.rent * 12,
        usagePurpose: spec.type === "Shop" ? "Commercial" : "Residential",
        electricityMeterSerial: `EM-${b.code}-${spec.unitNumber}`,
        waterMeterSerial: spec.type === "Shop" ? null : `WM-${b.code}-${spec.unitNumber}`,
      },
    });
    // Phase 0 step 9 (ADR-005): the rents live on the pm RentalProfile; the columns above are the mirror.
    await createRentalProfile(db, unit, pickRentalValues(unit));
    units.set(`${spec.building}-${spec.unitNumber}`, { id: unit.id, spec, index });
    if (spec.owner !== null) {
      const owner = OWNERS[spec.owner];
      await db.$transaction(async (tx) => {
        await createOwnershipRecord(
          { unitId: unit.id, companyId: C, ownerId: owners[spec.owner!].id, startDate: cal.at(-11, 1), isActive: true },
          tx,
        );
        // Phase 0 step 8: the fee terms hang under the Unit's open Mandate, which createOwnershipRecord opened.
        await createFeeSettingsUnderMandate(tx, { companyId: C, unitId: unit.id, serviceFeeType: owner.fee.type, serviceFeeValue: owner.fee.value, additionalFees: [] });
      });
    }
  }
  const unitOf = (key: string) => units.get(key)!;

  // --------------------------------------------------- Staff and payroll setup
  const transport = await db.allowance.create({ data: { companyId: C, name: "Transport", amount: 50 } });
  const staff: Array<{ id: string; name: string }> = [];
  for (const s of STAFF) {
    // As the Staff screen does with Login Access on: a MANAGER login, then its Building assignments.
    const login = s.login
      ? await db.user.create({
          data: { companyId: C, email: s.login, name: s.name, password: passwordHash, role: "MANAGER", phone: DEMO_PHONE, isActive: true },
        })
      : null;
    for (const key of s.buildings ?? []) {
      await db.staffAssignment.create({ data: { companyId: C, userId: login!.id, buildingId: buildings[key].id, role: "MANAGER", startedAt: cal.at(-6, 1) } });
    }
    const e = await db.employee.create({
      data: {
        companyId: C,
        fullName: s.name,
        employeeCode: s.code,
        role: "MANAGER",
        phone: DEMO_PHONE,
        emergencyContactPhone: DEMO_PHONE,
        joiningDate: cal.at(-6, 1),
        ...(login ? { email: s.login, loginEnabled: true, userId: login.id } : {}),
      },
    });
    const structure = await db.salaryStructure.create({
      data: { companyId: C, employeeId: e.id, basicSalary: s.basic, grossSalary: s.basic + (s.transport ? transport.amount : 0), effectiveFrom: cal.at(-6, 1), effectiveTo: null },
    });
    if (s.transport) {
      await db.salaryStructureAllowance.create({ data: withAddedCompanyId({ salaryStructureId: structure.id, allowanceId: transport.id }, C) });
    }
    staff.push({ id: e.id, name: s.name });
  }

  // ------------------------------------------------- Supplies and Shop Products
  await seedUnitsOfMeasure(db, C); // as a new Company gets them
  const uom = async (name: string) => (await db.unitOfMeasure.findFirstOrThrow({ where: { companyId: C, name } })).id;
  const piece = await uom("piece");
  const box = await uom("box");
  const inventoryCategory = {
    electrical: (await db.inventoryCategory.create({ data: { companyId: C, name: "Electrical" } })).id,
    plumbing: (await db.inventoryCategory.create({ data: { companyId: C, name: "Plumbing" } })).id,
    cleaning: (await db.inventoryCategory.create({ data: { companyId: C, name: "Cleaning" } })).id,
  };
  const supplies = {} as Record<"bulb" | "pipe" | "cleaner", string>;
  for (const s of [
    { key: "bulb", name: "LED bulb 12W", categoryId: inventoryCategory.electrical, buyingUnitId: box, buyingUnitSize: 10, opening: 40, cost: 1.5, min: 10 },
    { key: "pipe", name: "PVC pipe 1/2 inch (3 m)", categoryId: inventoryCategory.plumbing, buyingUnitId: null, buyingUnitSize: null, opening: 20, cost: 3, min: 5 },
    { key: "cleaner", name: "Floor cleaner 5 L", categoryId: inventoryCategory.cleaning, buyingUnitId: null, buyingUnitSize: null, opening: 10, cost: 6, min: 3 },
  ] as const) {
    // As the Inventory screen does: the Supply with no stock, then its Opening Stock.
    const itemUnits = await resolveItemUnits(db, C, { baseUnitId: piece, buyingUnitId: s.buyingUnitId, buyingUnitSize: s.buyingUnitSize });
    const opening = planOpeningBatch({ openingStock: s.opening, openingCostPerUnit: s.cost, openingDate: openingDate.toISOString(), now: new Date() });
    supplies[s.key] = await runStock(async (tx) => {
      const created = await tx.inventoryItem.create({
        data: {
          companyId: C,
          name: s.name,
          categoryId: s.categoryId,
          quantityOnHand: 0,
          minimumStockLevel: s.min,
          baseUnitId: itemUnits.baseUnitId,
          buyingUnitId: itemUnits.buyingUnitId,
          buyingUnitSize: itemUnits.buyingUnitSize,
        },
      });
      await openStock(tx, { companyId: C, kind: "SUPPLY", itemId: created.id, plan: opening, recordedById: A });
      return created.id;
    });
  }
  const shopCategory = {
    drinks: (await db.saleProductCategory.create({ data: { companyId: C, name: "Drinks" } })).id,
    groceries: (await db.saleProductCategory.create({ data: { companyId: C, name: "Groceries" } })).id,
  };
  const products = {} as Record<"water" | "rice" | "oil" | "sugar", string>;
  for (const p of [
    { key: "water", name: "Drinking water 1.5 L", categoryId: shopCategory.drinks, price: 0.75, opening: 120, cost: 0.4, min: 24 },
    { key: "rice", name: "Rice 5 kg", categoryId: shopCategory.groceries, price: 9, opening: 20, cost: 6.5, min: 5 },
    { key: "oil", name: "Cooking oil 3 L", categoryId: shopCategory.groceries, price: 7.5, opening: 15, cost: 5, min: 4 },
    { key: "sugar", name: "Sugar 2 kg", categoryId: shopCategory.groceries, price: 3, opening: 30, cost: 2, min: 6 },
  ] as const) {
    const itemUnits = await resolveItemUnits(db, C, { baseUnitId: piece });
    const opening = planOpeningBatch({ openingStock: p.opening, openingCostPerUnit: p.cost, openingDate: openingDate.toISOString(), now: new Date() });
    products[p.key] = await runStock(async (tx) => {
      const created = await tx.saleProduct.create({
        data: {
          companyId: C,
          name: p.name,
          categoryId: p.categoryId,
          quantityOnHand: 0,
          unitOfMeasure: itemUnits.baseUnitName,
          baseUnitId: itemUnits.baseUnitId,
          buyingUnitId: itemUnits.buyingUnitId,
          buyingUnitSize: itemUnits.buyingUnitSize,
          sellingPrice: p.price,
          minimumStockLevel: p.min,
        },
      });
      await openStock(tx, { companyId: C, kind: "SHOP_PRODUCT", itemId: created.id, plan: opening, recordedById: A });
      return created.id;
    });
  }
  await ensureSaleCounter(db, C);

  // ------------------------------------------------- Opening Balances confirmed
  await run((tx) =>
    confirmOpeningBalances(tx, C, { memo: "Balances carried over from the old books" }, { createdById: A }),
  );
  log("  Opening Balances confirmed");

  // ---------------------------------------------------------- Tenants and Leases
  type LeaseRef = { leaseId: string; tenantId: string; unitKey: string; rent: number; deposit: number; spec: (typeof TENANTS)[number] };
  const leases: LeaseRef[] = [];
  let contract = 1;
  const createLease = async (spec: (typeof TENANTS)[number]) => {
    const unit = unitOf(spec.unit);
    // A Tenant portal login, as linking a TENANT user on the Tenant screen gives.
    const login = spec.login
      ? await db.user.create({
          data: { companyId: C, email: spec.login, name: spec.name, password: passwordHash, role: "TENANT", phone: DEMO_PHONE, isActive: true },
        })
      : null;
    const tenant = await db.tenant.create({
      data: {
        companyId: C,
        ...(login ? { userId: login.id, contactEmail: spec.login } : {}),
        displayName: spec.name,
        gender: spec.gender,
        contactPhone: DEMO_PHONE,
        idType: "National ID",
        nationalId: `SO-${2100000 + unit.index * 7919}`,
        nationality: "Somali",
        occupation: spec.occupation,
        emergencyContactName: "Family contact",
        emergencyContactPhone: DEMO_PHONE,
      },
    });
    const startDate = cal.start(spec.fromMonth);
    const data = leaseCreateSchema.parse({
      contractNumber: `HH-${cal.key(1).slice(0, 4)}-${String(contract++).padStart(3, "0")}`,
      startDate,
      endDate: new Date(Date.UTC(startDate.getUTCFullYear() + 1, startDate.getUTCMonth(), 0)),
      rentAmount: unit.spec.rent,
      securityDeposit: unit.spec.rent,
      paymentFrequency: "MONTHLY",
      billingPeriodMonths: 1,
      status: "ACTIVE",
      leasePeriodMonths: 12,
      numberOfMonths: 12,
      termsAndConditions: "Rent is due on the 5th of each month. One month's rent is held as Security Deposit.",
      tenants: [{ tenantId: tenant.id, role: "PRIMARY" }],
    });
    const lease = await runCreateLeaseTransaction({ companyId: C, unitId: unit.id, data });
    leases.push({ leaseId: lease.id, tenantId: tenant.id, unitKey: spec.unit, rent: unit.spec.rent, deposit: unit.spec.rent, spec });
  };

  /** Meter readings so far, per Unit and meter. */
  const meter = new Map<string, number>();

  /**
   * A month's Invoice for a Lease, as "New Invoice" builds it: rent (and the
   * Security Deposit on the first), plus last month's Utility Charges priced
   * from the Meter Readings entered on it.
   */
  const issueInvoice = async (lease: LeaseRef, month: number) => {
    const unit = unitOf(lease.unitKey);
    const periodStartDate = cal.start(month);
    const periodEndDate = cal.end(month);
    const dueDate = cal.at(month, 5);
    const includeSecurityDeposit = month === lease.spec.fromMonth;
    const amounts = resolveInvoiceAmounts({
      includeRent: true,
      includeSecurityDeposit,
      rentAmountInput: lease.rent,
      leaseSecurityDeposit: lease.deposit,
    });
    const prepared: PreparedUtilityCharge[] = [];
    if (month > lease.spec.fromMonth) {
      const usage = usageFor(unit.index, month - 1);
      const kinds: UtilityChargeType[] = unit.spec.type === "Shop" ? ["ELECTRICITY", "WASTE"] : ["ELECTRICITY", "WATER", "WASTE"];
      for (const type of kinds) {
        const meterKey = `${unit.id}:${type}`;
        const reading = type === "WASTE" ? null : (meter.get(meterKey) ?? 0) + usage[type];
        prepared.push(
          await prepareUtilityCharge({
            companyId: C,
            unitId: unit.id,
            leaseId: lease.leaseId,
            type,
            periodStart: cal.start(month - 1),
            periodEnd: cal.end(month - 1),
            currentReading: reading,
            readingDate: type === "WASTE" ? null : cal.at(month, 1, 8),
            createdById: A,
          }),
        );
        if (reading !== null) meter.set(meterKey, reading);
      }
    }
    const withUtilities = addChargesToInvoice(
      { waterAmount: null, electricityAmount: null, wasteAmount: null, totalAmount: amounts.totalAmount, paidAmount: 0 },
      prepared,
    );
    const clash = await findExistingInvoiceForPeriod({
      companyId: C,
      tenantId: lease.tenantId,
      unitId: unit.id,
      leaseId: lease.leaseId,
      periodStartDate,
      periodEndDate,
    });
    if (clash) throw new Error(`Invoice ${clash.invoiceNumber} already covers ${cal.key(month)}`);
    const invoice = await db.invoice.create({
      data: {
        companyId: C,
        tenantId: lease.tenantId,
        unitId: unit.id,
        buildingId: buildings[unit.spec.building].id,
        leaseId: lease.leaseId,
        invoiceNumber: await generateInvoiceNumber(C),
        totalAmount: withUtilities.totalAmount,
        rentAmount: amounts.rentAmount,
        securityDepositAmount: amounts.includesSecurityDeposit ? amounts.securityDepositAmount : null,
        includesSecurityDeposit: amounts.includesSecurityDeposit,
        waterAmount: withUtilities.waterAmount,
        electricityAmount: withUtilities.electricityAmount,
        wasteAmount: withUtilities.wasteAmount,
        isUtilityOnly: false,
        paidAmount: 0,
        balance: withUtilities.totalAmount,
        status: computeInvoiceStatus(withUtilities.totalAmount, 0, dueDate),
        rentPeriod: "MONTHLY",
        invoiceDate: cal.at(month, 1),
        dueDate,
        periodStartDate,
        periodEndDate,
        notes: includeSecurityDeposit ? "First month's rent and Security Deposit" : undefined,
      },
    });
    for (const charge of prepared) await db.utilityCharge.create({ data: { ...charge, invoiceId: invoice.id } });
    await attachPendingUtilityCharges(invoice.id);
    // The controller posts with syncInvoiceBooksNow (which logs failures); the seed must not hide one.
    await run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: invoice.id, createdById: A }));
    return invoice.id;
  };

  /** A Payment as "Record Payment" saves it: split by charge, cash in, Invoice + Owner Ledger + books. */
  const recordPayment = async (invoiceId: string, amount: number, paidAt: Date, via: keyof typeof viaAccount) => {
    const invoice = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    const allocation = await resolveNewPaymentAllocation({ companyId: C, invoice, amount });
    const receiptNumber = await generateReceiptNumber(C);
    const accountId = viaAccount[via];
    const created = await run(async (tx) => {
      const payment = await tx.financialPayment.create({
        data: {
          companyId: C,
          invoiceId: invoice.id,
          tenantId: invoice.tenantId,
          unitId: invoice.unitId,
          leaseId: invoice.leaseId,
          amount,
          billedAmount: invoice.totalAmount,
          ...chargesToPaymentFields(allocation),
          paymentMethodId: viaMethod[via],
          accountId,
          paymentMonth: calendarMonthKey(invoice.periodStartDate, await companyTimeZone(db, C)),
          paidAt,
          status: amount >= invoice.balance ? "PAID" : "PARTIAL",
          receiptNumber,
          recordedById: A,
        },
      });
      await postCashAndBank(tx, {
        companyId: C,
        entries: planPaymentEntries({ accountId, amount }),
        description: `Payment ${receiptNumber}`,
        referenceType: CASH_AND_BANK_REFERENCE.PAYMENT,
        referenceId: payment.id,
        requireActive: true,
      });
      const books = await recordPaymentInBooks(tx, {
        companyId: C,
        payment: { ...payment, unitId: invoice.unitId },
        allocation,
        recordedById: A,
      });
      return books.invoice;
    });
    await afterPaymentCommitted(created);
  };

  /** An Expense as the Expense screen saves it (Cash & Bank, Owner Charge, books). */
  const recordExpense = async (e: {
    title: string;
    amount: number;
    category: keyof typeof category;
    account: keyof typeof acc;
    date: Date;
    building: keyof typeof buildings;
    unitKey?: string;
    ownerChargeable?: boolean;
    maintenanceRequestId?: string;
    description?: string;
  }) => {
    await run(async (tx) => {
      const created = await tx.expense.create({
        data: {
          companyId: C,
          title: e.title,
          amount: e.amount,
          description: e.description ?? null,
          categoryId: category[e.category],
          isOwnerChargeable: !!e.ownerChargeable,
          expenseDate: e.date,
          buildingId: buildings[e.building].id,
          accountId: acc[e.account],
          ...(e.unitKey ? { unitId: unitOf(e.unitKey).id } : {}),
          ...(e.maintenanceRequestId ? { maintenanceRequestId: e.maintenanceRequestId } : {}),
        },
      });
      await syncExpenseMoney(tx, {
        companyId: C,
        expenseId: created.id,
        before: null,
        after: {
          id: created.id,
          title: created.title,
          amount: created.amount,
          accountId: created.accountId ?? null,
          categoryId: created.categoryId,
          expenseDate: created.expenseDate ?? null,
          createdAt: created.createdAt,
          buildingId: created.buildingId ?? null,
          unitId: created.unitId ?? null,
          isOwnerChargeable: created.isOwnerChargeable,
        },
        recordedById: A,
      });
    });
  };

  const transfer = async (amount: number, from: keyof typeof acc, to: keyof typeof acc, date: Date, reference: string) => {
    await run(async (tx) => {
      const t = await tx.bankDeposit.create({
        data: { companyId: C, amount, depositedAt: date, fromAccountId: acc[from], toAccountId: acc[to], referenceNumber: reference },
      });
      await postTransfer(tx, { companyId: C, transfer: t, recordedById: A });
    });
  };

  /** Payroll for a month: draft (advances deducted), processed (advances recovered), paid. */
  const runPayroll = async (month: number) => {
    const periodStart = cal.start(month);
    const periodEnd = cal.end(month);
    const lineData: ReturnType<typeof computePayrollLine>[] = [];
    for (const s of staff) {
      const structure = await findActiveSalaryStructure(C, s.id, periodStart, periodEnd);
      if (!structure) throw new Error(`No salary structure for ${s.name}`);
      const { amount } = await getLumpSumAdvanceDeduction(C, s.id);
      lineData.push(computePayrollLine(structure, amount));
    }
    const payroll = await db.payroll.create({
      data: {
        companyId: C,
        year: periodStart.getUTCFullYear(),
        month: periodStart.getUTCMonth() + 1,
        payDate: cal.at(month, 28),
        periodStart,
        periodEnd,
        status: "DRAFT",
      },
    });
    for (const line of lineData) {
      const created = await db.payrollLine.create({
        data: withAddedCompanyId(
          {
            payrollId: payroll.id,
            employeeId: line.employeeId,
            salaryStructureId: line.salaryStructureId,
            basicSalary: line.basicSalary,
            grossSalary: line.grossSalary,
            totalAllowances: line.totalAllowances,
            totalDeductions: line.totalDeductions,
            advanceDeduction: line.advanceDeduction,
            netSalary: line.netSalary,
            allowanceBreakdown: line.allowanceBreakdown,
            deductionBreakdown: line.deductionBreakdown,
          },
          C,
        ),
      });
      const name = staff.find((s) => s.id === line.employeeId)!.name;
      await run(async (tx) => {
        await tx.payslip.create({
          data: {
            companyId: C,
            payrollId: payroll.id,
            employeeId: line.employeeId,
            payrollLineId: created.id,
            basicSalary: line.basicSalary,
            grossSalary: line.grossSalary,
            totalAllowances: line.totalAllowances,
            totalDeductions: line.totalDeductions,
            advanceDeduction: line.advanceDeduction,
            netSalary: line.netSalary,
            allowanceBreakdown: line.allowanceBreakdown,
            deductionBreakdown: line.deductionBreakdown,
          },
        });
        await tx.payrollLine.update({ where: { id: created.id }, data: { status: "PROCESSED" } });
        await recoverSalaryAdvances(tx, {
          companyId: C,
          employeeId: line.employeeId,
          payrollLineId: created.id,
          staffName: name,
          date: cal.at(month, 27),
          recordedById: A,
        });
      });
      await run((tx) =>
        paySalaryLine(tx, {
          companyId: C,
          lineId: created.id,
          accountId: acc.salaam,
          netAmount: line.netSalary,
          staffName: name,
          paidAt: cal.at(month, 28),
          recordedById: A,
        }),
      );
    }
    await db.payroll.update({ where: { id: payroll.id }, data: { status: "PAID" } });
  };

  const ownerPayout = async (owner: number, amount: number, date: Date, account: keyof typeof acc) => {
    const balance = await getOwnerBalance(owners[owner].id, C);
    if (amount > balance + 0.001) throw new Error(`Owner Payout ${amount} is more than ${owners[owner].name}'s balance ${balance}`);
    await run((tx) =>
      recordOwnerPayout(tx, {
        companyId: C,
        ownerId: owners[owner].id,
        ownerName: owners[owner].name,
        accountId: acc[account],
        amount,
        note: `Owner payout (${date.toISOString().slice(0, 7)}), bank transfer`,
        recordedById: A,
        now: date,
      }),
    );
  };

  /** Owner Invoices for a month: every Owner, every Unit held on the 1st, at its Service Charge Rate. */
  const issueOwnerInvoices = async (month: number) => {
    const ids: string[] = [];
    for (const owner of owners) {
      const draft = await draftOwnerInvoice({ companyId: C, ownerId: owner.id, month: cal.key(month), scope: null });
      const created = await createOwnerInvoice({
        companyId: C,
        ownerId: owner.id,
        month: cal.key(month),
        invoiceDate: cal.at(month, 2),
        dueDate: cal.at(month, 10),
        lines: draft.lines.map((l) => ({ unitId: l.unitId, rate: l.rate ?? 0 })),
        createdById: A,
        scope: null,
      });
      ids.push(created.id);
    }
    return ids;
  };

  /** "Record payment" on an Owner Invoice: from the Owner's balance, or into a Cash & Bank Account. */
  const payOwnerInvoice = async (invoiceId: string, paidAt: Date, via: "balance" | keyof typeof viaAccount, share = 1) => {
    const invoice = await db.ownerInvoice.findUniqueOrThrow({ where: { id: invoiceId } });
    const amount = share >= 1 ? invoice.balance : round2(Math.floor(invoice.balance * share));
    await recordOwnerInvoicePayment({
      companyId: C,
      invoiceId,
      amount,
      ...(via === "balance"
        ? { source: "OWNER_BALANCE" as const }
        : { source: "ACCOUNT" as const, accountId: viaAccount[via], paymentMethodId: viaMethod[via] }),
      paidAt,
      recordedById: A,
      scope: null,
    });
  };

  const sale = async (input: {
    tenant: number;
    date: Date;
    lines: Array<[keyof typeof products, number]>;
    status: "PAID" | "PARTIAL_PAID" | "CUSTOMER_ACCOUNT";
    amountPaid?: number;
    discount?: number;
    account?: keyof typeof acc;
    method?: keyof typeof method;
  }) => {
    const lease = leases[input.tenant];
    const result = await runStock((tx) =>
      recordShopSale(tx, {
        companyId: C,
        tenantId: lease.tenantId,
        unitId: unitOf(lease.unitKey).id,
        cashierId: A,
        soldAt: input.date,
        sale: {
          lines: input.lines.map(([p, quantity]) => ({ productId: products[p], quantity })),
          paymentStatus: input.status,
          amountPaid: input.amountPaid,
          paidIntoAccountId: input.status === "CUSTOMER_ACCOUNT" ? null : acc[input.account ?? "cash"],
          paymentMethodId: input.status === "CUSTOMER_ACCOUNT" ? null : method[input.method ?? "cash"],
          discount: input.discount,
        },
        canDiscount: true,
      }),
    );
    return result.sale.id;
  };

  const supplyStockIn = async (key: keyof typeof supplies, quantity: number, cost: number, date: Date, account: keyof typeof acc, supplierId: string, reference: string, inBuyingUnit = false) => {
    await runStock(async (tx) => {
      const item = await tx.inventoryItem.findFirstOrThrow({ where: { id: supplies[key], companyId: C } });
      const plan = planStockIn(
        { quantity, inBuyingUnit, costPerUnit: cost, receivedAt: date.toISOString(), cashAndBankAccountId: acc[account], supplierId, now: new Date() },
        { buyingUnitSize: item.buyingUnitId ? item.buyingUnitSize : null },
      );
      const { batch, quantityOnHand } = await stockIn(tx, {
        companyId: C,
        kind: "SUPPLY",
        itemId: item.id,
        plan,
        description: `Stock In: ${item.name} (${reference})`,
        reference,
        recordedById: A,
      });
      await tx.inventoryStockReceipt.create({
        data: { itemId: item.id, companyId: C, quantityReceived: batch.quantityReceived, balanceAfter: quantityOnHand, reference, receivedAt: plan.receivedAt, recordedById: A, stockBatchId: batch.id },
      });
    });
  };

  const productStockIn = async (key: keyof typeof products, quantity: number, cost: number, date: Date, account: keyof typeof acc, supplierId: string, reference: string) => {
    await runStock(async (tx) => {
      const product = await tx.saleProduct.findFirstOrThrow({ where: { id: products[key], companyId: C } });
      const plan = planStockIn(
        { quantity, costPerUnit: cost, receivedAt: date.toISOString(), cashAndBankAccountId: acc[account], supplierId, now: new Date() },
        { buyingUnitSize: product.buyingUnitId ? product.buyingUnitSize : null },
      );
      await stockIn(tx, {
        companyId: C,
        kind: "SHOP_PRODUCT",
        itemId: product.id,
        plan,
        description: `Stock In: ${product.name} (${reference})`,
        reference,
        recordedById: A,
      });
    });
  };

  const useSupply = async (key: keyof typeof supplies, quantity: number, date: Date, extra: { reason: string; unitKey?: string; maintenanceRequestId?: string; chargeToOwner?: boolean }) => {
    await runStock((tx) =>
      recordSupplyUsage(tx, {
        companyId: C,
        itemId: supplies[key],
        quantity,
        usedAt: date,
        reason: extra.reason,
        maintenanceRequestId: extra.maintenanceRequestId ?? null,
        unitId: extra.unitKey ? unitOf(extra.unitKey).id : null,
        chargeToOwner: !!extra.chargeToOwner,
        recordedById: A,
      }),
    );
  };

  const firstBatch = async (itemId: string) =>
    (await db.stockBatch.findFirstOrThrow({ where: { companyId: C, itemId }, orderBy: { receivedAt: "asc" } })).id;

  /** Bulk Utility Bills for a month's usage, received on the 3rd of the next month. */
  const billUtilities = async (usageMonth: number) => {
    const bills: Record<string, string> = {};
    for (const [bKey, building] of Object.entries(buildings) as Array<[keyof typeof buildings, Ref]>) {
      const inBuilding = [...units.values()].filter((u) => u.spec.building === bKey);
      const occupied = inBuilding.filter((u) =>
        leases.some((l) => l.unitKey === `${bKey}-${u.spec.unitNumber}` && l.spec.fromMonth <= usageMonth),
      );
      // The main meter also counts common areas and losses (about 6%).
      const sum = (type: "ELECTRICITY" | "WATER") =>
        Math.round(
          occupied
            .filter((u) => type === "ELECTRICITY" || u.spec.type !== "Shop")
            .reduce((s, u) => s + usageFor(u.index, usageMonth)[type], 0) * 1.06,
        );
      for (const type of ["ELECTRICITY", "WATER", "WASTE"] as const) {
        const bill = await run((tx) =>
          createBulkUtilityBillTx(tx, {
            companyId: C,
            utilityCompanyId: provider[type].id,
            buildingId: building.id,
            bill: {
              periodStart: cal.start(usageMonth),
              periodEnd: cal.end(usageMonth),
              billDate: cal.at(usageMonth + 1, 3, 12),
              dueDate: cal.at(usageMonth + 1, 15, 12),
              usage: type === "WASTE" ? undefined : sum(type),
              reference: `${type.slice(0, 2)}-${bKey.toUpperCase()}-${cal.key(usageMonth)}`,
            },
            createdById: A,
          }),
        );
        bills[`${bKey}:${type}`] = bill.id;
      }
    }
    return bills;
  };

  const payBill = async (billId: string, amount: number | "ALL", date: Date, account: keyof typeof acc) => {
    await run(async (tx) => {
      const bill = await tx.bulkUtilityBill.findUniqueOrThrow({ where: { id: billId } });
      await recordBulkUtilityBillPaymentTx(tx, {
        companyId: C,
        billId,
        amount: amount === "ALL" ? bill.balance : amount,
        accountId: acc[account],
        paymentMethodId: method.bank,
        paidAt: date,
        recordedById: A,
      });
    });
  };

  const monthEnd = async (month: 1 | 2 | 3) => {
    log(`  ${cal.label(month)} done`);
    await options.onMonthEnd?.({ companyId: C, month, monthEnd: cal.monthEnd(month), label: cal.label(month) });
  };

  // ============================================================== month 1
  log(`  ${cal.label(1)}`);
  for (const spec of TENANTS.filter((t) => t.fromMonth === 1)) await createLease(spec);
  const invoicesOf: Record<number, Map<LeaseRef, string>> = { 1: new Map(), 2: new Map(), 3: new Map() };
  const issueMonth = async (month: number) => {
    for (const lease of leases.filter((l) => l.spec.fromMonth <= month)) {
      invoicesOf[month].set(lease, await issueInvoice(lease, month));
    }
  };
  const collectMonth = async (month: number) => {
    for (const [i, lease] of leases.entries()) {
      const invoiceId = invoicesOf[month].get(lease);
      if (lease.spec.catchUp === month) {
        const earlier = await db.invoice.findUniqueOrThrow({ where: { id: invoicesOf[month - 1].get(lease)! } });
        if (earlier.balance > 0) await recordPayment(earlier.id, earlier.balance, cal.at(month, 4), lease.spec.via);
      }
      if (!invoiceId) continue;
      const share = lease.spec.paid[month] ?? 0;
      if (share <= 0) continue;
      const invoice = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
      const amount = share >= 1 ? invoice.balance : round2(Math.floor(invoice.totalAmount * share));
      await recordPayment(invoiceId, amount, cal.at(month, 3 + (i % 6)), lease.spec.via);
    }
  };
  await issueMonth(1);
  await collectMonth(1);
  for (const lease of leases) await syncSchedulesFromInvoices(lease.leaseId);
  const ownerInvoices1 = await issueOwnerInvoices(1);

  await recordExpense({ title: "Security guards — Hodan Towers", amount: 150, category: "security", account: "salaam", date: cal.at(1, 25), building: "hodan" });
  await recordExpense({ title: "Security guards — Bakara Plaza", amount: 150, category: "security", account: "salaam", date: cal.at(1, 25), building: "bakara" });
  await recordExpense({ title: "Security guards — Waberi Heights", amount: 150, category: "security", account: "salaam", date: cal.at(1, 25), building: "waberi" });
  await recordExpense({ title: "Compound cleaning — Waberi Heights", amount: 50, category: "cleaning", account: "cash", date: cal.at(1, 21), building: "waberi" });
  await recordExpense({ title: "Stairwell cleaning", amount: 60, category: "cleaning", account: "cash", date: cal.at(1, 20), building: "hodan" });
  await recordExpense({ title: "Office stationery and printer paper", amount: 45, category: "office", account: "cash", date: cal.at(1, 8), building: "hodan" });
  await recordExpense({ title: "Generator fuel", amount: 100, category: "fuel", account: "premier", date: cal.at(1, 18), building: "bakara" });

  await supplyStockIn("bulb", 3, 15, cal.at(1, 10), "cash", supplier.hardware, "HW-1043", true); // 3 boxes of 10
  await useSupply("bulb", 6, cal.at(1, 15), { reason: "Corridor lights, Hodan Towers" });
  await sale({ tenant: 0, date: cal.at(1, 12), lines: [["water", 6], ["rice", 1]], status: "PAID", account: "evc", method: "evc" });
  await sale({ tenant: 3, date: cal.at(1, 18), lines: [["rice", 1], ["oil", 1]], status: "CUSTOMER_ACCOUNT" });

  await transfer(1000, "cash", "salaam", cal.at(1, 20), "DEP-0001");
  await runPayroll(1);
  await monthEnd(1);

  // ============================================================== month 2
  log(`  ${cal.label(2)}`);
  for (const spec of TENANTS.filter((t) => t.fromMonth === 2)) await createLease(spec);
  await issueMonth(2);
  await collectMonth(2);
  for (const lease of leases) await syncSchedulesFromInvoices(lease.leaseId);
  const ownerInvoices2 = await issueOwnerInvoices(2);

  const julyBills = await billUtilities(1);
  for (const id of Object.values(julyBills)) await payBill(id, "ALL", cal.at(2, 10), "salaam");

  const leak = await db.maintenanceRequest.create({
    data: {
      companyId: C,
      buildingId: buildings.hodan.id,
      unitId: unitOf("hodan-201").id,
      title: "Water leaking under bathroom sink",
      description: "Tenant reported water pooling under the sink; the waste pipe joint had cracked.",
      status: "COMPLETED",
      priority: "HIGH",
      reportedAt: cal.at(2, 11),
      scheduledAt: cal.at(2, 12),
      completedAt: cal.at(2, 12),
      reportedById: A,
      assignedToId: A,
    },
  });
  await recordExpense({
    title: "Plumber — bathroom pipe repair, Unit 201",
    amount: 120,
    category: "repairs",
    account: "evc",
    date: cal.at(2, 12),
    building: "hodan",
    unitKey: "hodan-201",
    ownerChargeable: true,
    maintenanceRequestId: leak.id,
    description: "Plumber's labour. Charged to the Owner.",
  });
  await recordExpense({ title: "Security guards — Hodan Towers", amount: 150, category: "security", account: "salaam", date: cal.at(2, 25), building: "hodan" });
  await recordExpense({ title: "Security guards — Bakara Plaza", amount: 150, category: "security", account: "salaam", date: cal.at(2, 25), building: "bakara" });
  await recordExpense({ title: "Security guards — Waberi Heights", amount: 150, category: "security", account: "salaam", date: cal.at(2, 25), building: "waberi" });
  await recordExpense({ title: "Compound cleaning — Waberi Heights", amount: 50, category: "cleaning", account: "cash", date: cal.at(2, 21), building: "waberi" });
  await recordExpense({ title: "Stairwell cleaning", amount: 60, category: "cleaning", account: "cash", date: cal.at(2, 20), building: "hodan" });
  await recordExpense({ title: "Generator fuel", amount: 100, category: "fuel", account: "premier", date: cal.at(2, 18), building: "bakara" });

  await supplyStockIn("pipe", 30, 3.2, cal.at(2, 8), "evc", supplier.hardware, "HW-1102");
  await useSupply("pipe", 2, cal.at(2, 12), { reason: "Replaced the cracked waste pipe", maintenanceRequestId: leak.id });
  await useSupply("bulb", 5, cal.at(2, 20), { reason: "Replaced all bulbs in the flat", unitKey: "bakara-101", chargeToOwner: true });
  await runStock(async (tx) =>
    adjustStock(tx, {
      companyId: C,
      kind: "SUPPLY",
      itemId: supplies.bulb,
      batchId: await firstBatch(supplies.bulb),
      adjustment: { kind: "QUANTITY_LOSS", quantity: 2, reason: "DAMAGED", note: "Dropped from the ladder", adjustedAt: cal.at(2, 25).toISOString() },
      recordedById: A,
    }),
  );

  await productStockIn("water", 200, 0.38, cal.at(2, 5), "premier", supplier.wholesale, "XW-5521");
  await sale({ tenant: 1, date: cal.at(2, 6), lines: [["oil", 2], ["sugar", 2]], status: "PARTIAL_PAID", amountPaid: 10 });
  await sale({ tenant: 5, date: cal.at(2, 14), lines: [["water", 24]], status: "PAID", discount: 2 });
  const wrongSale = await sale({ tenant: 4, date: cal.at(2, 22), lines: [["rice", 2]], status: "CUSTOMER_ACCOUNT" });
  await runStock((tx) =>
    voidShopSale(tx, { companyId: C, saleId: wrongSale, reason: "Rung up on the wrong Tenant", voidedById: A, now: cal.at(2, 23) }),
  );
  await run((tx) =>
    recordShopAccountPayment(tx, {
      companyId: C,
      tenantId: leases[3].tenantId,
      unitId: unitOf(leases[3].unitKey).id,
      amount: 16.5,
      paidIntoAccountId: acc.cash,
      paymentMethodId: method.cash,
      paidAt: cal.at(2, 28).toISOString(),
      recordedById: A,
      now: new Date(),
    }),
  );

  await run((tx) =>
    recordOwnerTopUp(tx, {
      companyId: C,
      ownerId: owners[2].id,
      ownerName: owners[2].name,
      accountId: acc.cash,
      amount: 200,
      note: "Top-up to cover repairs",
      recordedById: A,
      now: cal.at(2, 9),
    }),
  );
  // Abdirahman's first Owner Invoice is taken from his Owner Ledger balance; Fadumo pays hers in cash.
  const firstOwnerInvoice = await db.ownerInvoice.findUniqueOrThrow({ where: { id: ownerInvoices1[0] } });
  await recordOwnerInvoicePayment({
    companyId: C,
    invoiceId: firstOwnerInvoice.id,
    amount: firstOwnerInvoice.balance,
    source: "OWNER_BALANCE",
    paidAt: cal.at(2, 14),
    recordedById: A,
    scope: null,
  });
  const secondOwnerInvoice = await db.ownerInvoice.findUniqueOrThrow({ where: { id: ownerInvoices1[1] } });
  await recordOwnerInvoicePayment({
    companyId: C,
    invoiceId: secondOwnerInvoice.id,
    amount: secondOwnerInvoice.balance,
    source: "ACCOUNT",
    accountId: acc.cash,
    paymentMethodId: method.cash,
    paidAt: cal.at(2, 16),
    recordedById: A,
    scope: null,
  });
  await payOwnerInvoice(ownerInvoices1[2], cal.at(2, 12), "premier");
  await payOwnerInvoice(ownerInvoices1[3], cal.at(2, 17), "evc");
  await payOwnerInvoice(ownerInvoices1[4], cal.at(2, 19), "salaam");
  // Nimco's Owner Invoice is left unpaid, so it shows as overdue.
  await ownerPayout(0, 1000, cal.at(2, 15), "salaam");

  await run(async (tx) => {
    const advance = await tx.salaryAdvance.create({
      data: {
        companyId: C,
        employeeId: staff[2].id,
        accountId: acc.cash,
        amount: 100,
        remainingBalance: 100,
        requestDate: cal.at(2, 10),
        repaymentType: "LUMP_SUM",
        reason: "School fees",
        status: "APPROVED",
      },
    });
    await disburseSalaryAdvance(tx, { companyId: C, advance, staffName: staff[2].name, date: cal.at(2, 10), recordedById: A });
  });

  await transfer(1500, "evc", "salaam", cal.at(2, 20), "DEP-0002");
  await runPayroll(2);
  await monthEnd(2);

  // ============================================================== month 3
  log(`  ${cal.label(3)}`);
  await issueMonth(3);
  await collectMonth(3);
  for (const lease of leases) await syncSchedulesFromInvoices(lease.leaseId);
  await issueOwnerInvoices(3);

  const augustBills = await billUtilities(2);
  await payBill(augustBills["hodan:ELECTRICITY"], "ALL", cal.at(3, 10), "salaam");
  await payBill(augustBills["hodan:WATER"], "ALL", cal.at(3, 10), "salaam");
  await payBill(augustBills["bakara:ELECTRICITY"], 200, cal.at(3, 10), "premier"); // part paid

  await db.maintenanceRequest.create({
    data: {
      companyId: C,
      buildingId: buildings.bakara.id,
      title: "Generator making loud noise",
      description: "Backup generator vibrates and is noisy; needs a service.",
      status: "OPEN",
      priority: "URGENT",
      reportedAt: cal.at(3, 22),
      reportedById: A,
    },
  });
  await db.maintenanceRequest.create({
    data: {
      companyId: C,
      buildingId: buildings.waberi.id,
      unitId: unitOf("waberi-103").id,
      title: "Air conditioner not cooling",
      description: "Bedroom AC runs but blows warm air; technician booked to check the gas.",
      status: "IN_PROGRESS",
      priority: "MEDIUM",
      reportedAt: cal.at(3, 19),
      scheduledAt: cal.at(3, 24),
      reportedById: A,
      assignedToId: A,
    },
  });
  await db.maintenanceRequest.create({
    data: {
      companyId: C,
      buildingId: buildings.hodan.id,
      unitId: unitOf("hodan-402").id,
      title: "Kitchen tap dripping",
      description: "Tap washer worn out.",
      status: "OPEN",
      priority: "LOW",
      reportedAt: cal.at(3, 26),
      reportedById: A,
    },
  });
  await recordExpense({ title: "Security guards — Hodan Towers", amount: 150, category: "security", account: "salaam", date: cal.at(3, 25), building: "hodan" });
  await recordExpense({ title: "Security guards — Bakara Plaza", amount: 150, category: "security", account: "salaam", date: cal.at(3, 25), building: "bakara" });
  await recordExpense({ title: "Security guards — Waberi Heights", amount: 150, category: "security", account: "salaam", date: cal.at(3, 25), building: "waberi" });
  await recordExpense({ title: "Compound cleaning — Waberi Heights", amount: 50, category: "cleaning", account: "cash", date: cal.at(3, 21), building: "waberi" });
  await recordExpense({ title: "Stairwell cleaning", amount: 60, category: "cleaning", account: "cash", date: cal.at(3, 20), building: "hodan" });
  await recordExpense({ title: "Generator fuel", amount: 120, category: "fuel", account: "premier", date: cal.at(3, 18), building: "bakara" });

  await supplyStockIn("cleaner", 12, 6.5, cal.at(3, 5), "cash", supplier.hardware, "HW-1188");
  await useSupply("cleaner", 3, cal.at(3, 10), { reason: "Weekly cleaning, both Buildings" });
  await runStock(async (tx) =>
    adjustStock(tx, {
      companyId: C,
      kind: "SUPPLY",
      itemId: supplies.cleaner,
      batchId: await firstBatch(supplies.cleaner),
      adjustment: { kind: "COST_WRITE_DOWN", newCostPerUnit: 5, reason: "OTHER", note: "Supplier price dropped; old stock written down", adjustedAt: cal.at(3, 25).toISOString() },
      recordedById: A,
    }),
  );

  await productStockIn("rice", 20, 6.8, cal.at(3, 4), "premier", supplier.wholesale, "XW-5604");
  await sale({ tenant: 2, date: cal.at(3, 8), lines: [["sugar", 3], ["water", 6]], status: "CUSTOMER_ACCOUNT" });
  await sale({ tenant: 0, date: cal.at(3, 15), lines: [["rice", 1], ["oil", 1]], status: "PAID", account: "evc", method: "evc" });
  await sale({ tenant: 12, date: cal.at(3, 16), lines: [["water", 12], ["sugar", 1]], status: "PAID", account: "evc", method: "evc" });
  await sale({ tenant: 20, date: cal.at(3, 18), lines: [["rice", 2], ["oil", 1], ["water", 6]], status: "PAID" });
  await sale({ tenant: 25, date: cal.at(3, 21), lines: [["oil", 1], ["sugar", 2]], status: "CUSTOMER_ACCOUNT" });
  await run((tx) =>
    recordShopAccountPayment(tx, {
      companyId: C,
      tenantId: leases[1].tenantId,
      unitId: unitOf(leases[1].unitKey).id,
      amount: 5,
      paidIntoAccountId: acc.cash,
      paymentMethodId: method.cash,
      paidAt: cal.at(3, 20).toISOString(),
      recordedById: A,
      now: new Date(),
    }),
  );

  await payOwnerInvoice(ownerInvoices2[0], cal.at(3, 12), "balance");
  await payOwnerInvoice(ownerInvoices2[1], cal.at(3, 14), "evc");
  await payOwnerInvoice(ownerInvoices2[3], cal.at(3, 16), "salaam", 0.5);
  await ownerPayout(0, 1200, cal.at(3, 15), "salaam");
  await ownerPayout(1, 300, cal.at(3, 15), "premier");
  await ownerPayout(3, 600, cal.at(3, 16), "salaam");
  await ownerPayout(4, 400, cal.at(3, 16), "premier");
  await transfer(800, "cash", "premier", cal.at(3, 20), "DEP-0003");
  await runPayroll(3);

  // ------------------------------------- Two Units added this month (Waberi Heights 305 and 306)
  // Added last, so every record above keeps its place. Both are vacant, owned by Khadija from the
  // 1st of this month, and sit at the end of every unit list (Waberi Heights, top floor).
  //  - 305: a 4+1 flat whose fee settings were entered and then deleted (a soft-deleted
  //    UnitFeeSettings row), so no Service Fee applies to it.
  //  - 306: a rooftop studio not yet given a Unit Type ("Other"), so it has no Owner Service
  //    Charge rate and must be invoiced by hand.
  const addedOn = cal.start(4);
  const added: Array<{ unitNumber: string; type: UnitTypeKey | null; rent: number; meters: boolean; deletedFee?: { type: "PERCENTAGE" | "FIXED"; value: number } }> = [
    { unitNumber: "305", type: "4+1", rent: 550, meters: true, deletedFee: { type: "PERCENTAGE", value: 10 } },
    { unitNumber: "306", type: null, rent: 300, meters: false },
  ];
  for (const a of added) {
    const t = a.type ? unitTypes[a.type] : null;
    const b = buildings.waberi;
    const unit = await db.unit.create({
      data: {
        companyId: C,
        buildingId: b.id,
        unitNumber: a.unitNumber,
        floorNumber: 3,
        unitType: t ? t.name : "Other",
        ...(t ? { unitTypeId: t.id, sizeSqm: t.unitSizeSm, rooms: t.rooms, bathrooms: t.bathrooms, kitchens: t.kitchens } : { sizeSqm: 32, rooms: 1, bathrooms: 1, kitchens: 1 }),
        monthlyRent: a.rent,
        annualRent: a.rent * 12,
        usagePurpose: "Residential",
        electricityMeterSerial: a.meters ? `EM-${b.code}-${a.unitNumber}` : null,
        waterMeterSerial: a.meters ? `WM-${b.code}-${a.unitNumber}` : null,
      },
    });
    // Phase 0 step 9 (ADR-005): the rents live on the pm RentalProfile; the columns above are the mirror.
    await createRentalProfile(db, unit, pickRentalValues(unit));
    await db.$transaction(async (tx) => {
      await createOwnershipRecord({ unitId: unit.id, companyId: C, ownerId: owners[3].id, startDate: addedOn, isActive: true }, tx);
      if (a.deletedFee) {
        await createFeeSettingsUnderMandate(tx, { companyId: C, unitId: unit.id, serviceFeeType: a.deletedFee.type, serviceFeeValue: a.deletedFee.value, additionalFees: [], isDeleted: true });
      }
    });
  }
  await monthEnd(3);

  return {
    companyId: C,
    adminEmail: DEMO_ADMIN_EMAIL,
    password: DEMO_PASSWORD,
    managerEmails: STAFF.flatMap((s) => (s.login ? [s.login] : [])),
    ownerEmails: OWNERS.map((o) => o.email),
    tenantEmails: TENANTS.flatMap((t) => (t.login ? [t.login] : [])),
    booksStartDate: cal.ymd(S),
    months: [1, 2, 3].map((m) => cal.label(m)),
  };
}
