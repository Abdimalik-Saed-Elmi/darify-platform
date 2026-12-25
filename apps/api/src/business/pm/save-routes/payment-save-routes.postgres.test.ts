/**
 * THE SAVE ROUTES THAT TAKE, SPLIT, CANCEL OR REFUND A PAYMENT, AND THE PAYMENT SETTINGS AND CALLBACKS,
 * ON A REAL POSTGRESQL.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. A case is written once and runs on every
 * mount that serves it. After the cases, `also` proves what takes more than one request: a payment undone leaves every
 * figure where it was, and the same request twice takes the money once.
 *
 * WaafiPay is a stand-in on 127.0.0.1 that approves, declines, keeps the payer waiting or drops the line.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { inspect } from "node:util";
import { expect, vi } from "vitest";
import { hexId } from "@/test-support/pg-race";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { booked, changesOf, day, figures, NOW, proveSaveRoutes, said, type Actor, type Answer, type Changes, type Headers, type SaveRouteApp, type SaveRouteCase, type Snapshot } from "@/test-support/pg-save-routes";

const C = hexId(0xc0a); // Hamar Homes
const D = hexId(0xd0a); // another Company
const S = hexId(0xe0a); // a Company whose Property Management is suspended
const person = (n: number, name: string, role: string, companyId: string | null): Actor => ({ id: hexId(0xa000 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = person(1, "Ahmed", "ADMIN", C);
const MANAGER = person(2, "Hassan", "MANAGER", C); // of HODAN
const OTHER_MANAGER = person(3, "Yusuf", "MANAGER", C); // of BAKARA
const D_ADMIN = person(4, "Farah", "ADMIN", D);
const D_MANAGER = person(5, "Liban", "MANAGER", D);
const OWNER = person(6, "Nimco", "PROPERTY_OWNER", C);
const PLATFORM = person(7, "Sahra", "GLOBAL_ADMIN", null);
const AMINA = person(8, "Amina", "TENANT", C);
const CALI = person(9, "Cali", "TENANT", C);
const D_TENANT = person(10, "Deeqa", "TENANT", D);
const S_ADMIN = person(11, "Warsame", "ADMIN", S);
const S_MANAGER = person(12, "Idil", "MANAGER", S);
const BAKARA_OWNER = person(13, "Luul", "PROPERTY_OWNER", C); // of the Unit in BAKARA
const D_OWNER = person(14, "Fartun", "PROPERTY_OWNER", D);

const HODAN = hexId(0xb01);
const BAKARA = hexId(0xb02);
const D_BUILDING = hexId(0xb03);
const S_BUILDING = hexId(0xb04);
const UNIT = { owned: hexId(0x1001), company: hexId(0x1002), bakara: hexId(0x1003), foreign: hexId(0x1004) };
const TENANT = { owned: hexId(0x2001), company: hexId(0x2002), bakara: hexId(0x2003), foreign: hexId(0x2004) };
const LEASE = { owned: hexId(0x4001), company: hexId(0x4002), bakara: hexId(0x4003), foreign: hexId(0x4004) };
const PERIOD = { sep: hexId(0x6009), oct: hexId(0x6010), nov: hexId(0x6011), dec: hexId(0x6012) };
/** due: rent 400, deposit 300, water 25.50, power 14.50. cash: 410 of rent 410 + deposit 100 paid. waafi: paid by WaafiPay. waiting: the payer has not answered. */
const INVOICE = { due: hexId(0x7001), company: hexId(0x7002), cash: hexId(0x7003), waafi: hexId(0x7004), waiting: hexId(0x7005), cancelled: hexId(0x7006), bakara: hexId(0x7007), foreign: hexId(0x7008), offline: hexId(0x7009), power: hexId(0x700a) };
/** bakara: of the other Building. cancelled and bakaraCancelled: taken and cancelled again. */
const PAYMENT = { cash: hexId(0x7101), waafi: hexId(0x7102), foreign: hexId(0x7103), bakara: hexId(0x7104), cancelled: hexId(0x7105), bakaraCancelled: hexId(0x7106) };
const REF = { waafi: "INV-PAID-1", waiting: "INV-WAITING-1", checking: "INV-CHECKING-1", platform: "plat_waiting_1", platformChecking: "plat_checking_1" };
const CASH = { bank: hexId(0x8001), mobile: hexId(0x8002), foreign: hexId(0x8003), empty: hexId(0x8004) };
const METHOD = { bank: hexId(0x8101), waafi: hexId(0x8102), foreign: hexId(0x8103) };
const PLATFORM_PAYMENT = { asked: hexId(0x9101), waafi: hexId(0x9102), checking: hexId(0x9103), paid: hexId(0x9104), once: hexId(0x9105) };
const [PLAN, VERSION, MEMBERSHIP, PROMO] = [hexId(0x9201), hexId(0x9202), hexId(0x9203), hexId(0x9204)];
const [SUPPLIER, CATEGORY, PROVIDER, SALE] = [hexId(0x9301), hexId(0x9302), hexId(0x9303), hexId(0x9304)];
const CALLBACK = { token: "callback-token-of-c", signing: "signing-secret-of-c", platform: "callback-token-of-the-platform", dlr: "delivery-token-of-c" };
const API_KEY = "the-old-api-key";
const NOBODY = hexId(0xffff);
/** Ids the app makes in the seed. */
const made = { ownerInvoice: "", ownerInvoicePaid: "", ownerPayment: "", ownerPaymentCancelled: "", ownerPaymentBakara: "", ownerPaymentForeign: "", bill: "", billPaid: "", billPayment: "", bulk: "", bulkPaid: "", bulkPayment: "" };
const madeId = (param: string, of: keyof typeof made) => ({ get [param]() { return made[of]; } }) as Record<string, string>;

const db = async () => (await import("@/lib/prisma")).default;

async function seed(app: SaveRouteApp) {
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  const { encryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
  await add("subscription_plan", { id: PLAN, name: "Growth", monthly_price: 80, setup_price: 0, max_buildings: 5, max_staff_users: 10, ...at });
  await add("subscription_plan_version", { id: VERSION, plan_id: PLAN, version: 1, monthly_price: 49.5, setup_price: 0, price_per_extra_building: 10, max_buildings: 1, max_staff_users: 10, effective_from: day("2026-01-01") });
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Banadir Homes"], [S, "Jazeera Homes"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day("2026-01-01"), ...at });
    for (const capability of ["pm", "pos"]) await add("platform_entitlements", { id: `${id.slice(0, -2)}${capability}`, company_id: id, capability, source: "plan", status: id === S && capability === "pm" ? "suspended" : "active", starts_on: day("2026-01-01"), ...at });
  }
  await add("company_membership", { id: MEMBERSHIP, company_id: C, plan_id: PLAN, plan_version_id: VERSION, start_date: day("2026-11-20"), end_date: day("2026-12-20"), status: "ACTIVE", ...at });
  await app.raw.$executeRawUnsafe(`UPDATE company SET current_plan_id = '${PLAN}', current_membership_id = '${MEMBERSHIP}' WHERE id = '${C}'`);
  for (const u of [ADMIN, MANAGER, OTHER_MANAGER, D_ADMIN, D_MANAGER, OWNER, PLATFORM, AMINA, CALI, D_TENANT, S_ADMIN, S_MANAGER, BAKARA_OWNER, D_OWNER]) {
    await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, ...at });
  }
  for (const [id, companyId, name, manager] of [[HODAN, C, "Hodan Towers", MANAGER], [BAKARA, C, "Bakara Plaza", OTHER_MANAGER], [D_BUILDING, D, "Lido House", D_MANAGER], [S_BUILDING, S, "Jazeera House", S_MANAGER]] as const) {
    await add("building", { id, company_id: companyId, name, ...at });
    await add("staff_assignment", { id, company_id: companyId, user_id: manager.id, building_id: id, role: "MANAGER", is_active: true, ...at });
  }
  await add("core_persons", { id: hexId(0x3999), company_id: C, user_id: OWNER.id, kind: "INDIVIDUAL", origin: "RECORDED", name: OWNER.name, ...at });
  const users = { owned: AMINA, company: CALI, bakara: null, foreign: D_TENANT };
  for (const [i, key] of (["owned", "company", "bakara", "foreign"] as const).entries()) {
    const companyId = key === "foreign" ? D : C;
    const building = key === "foreign" ? D_BUILDING : key === "bakara" ? BAKARA : HODAN;
    const id = UNIT[key];
    await add("unit", { id, company_id: companyId, building_id: building, unit_number: key, floor_number: 1, status: "OCCUPIED", ...at });
    await add("pm_rental_profiles", { id, unit_id: id, company_id: companyId, status: "OCCUPIED", ...at });
    await add("pm_unit_letting_guards", { id, company_id: companyId });
    await add("core_persons", { id: hexId(0x3001 + i), company_id: companyId, kind: "INDIVIDUAL", origin: "RECORDED", name: key, phone: "+252615550101", ...at });
    await add("tenant", { id: TENANT[key], company_id: companyId, person_id: hexId(0x3001 + i), user_id: users[key]?.id ?? null, display_name: users[key]?.name ?? key, contact_phone: "+252615550101", is_active: true, ...at });
    await add("lease", { id: LEASE[key], company_id: companyId, unit_id: id, status: "ACTIVE", start_date: day("2026-01-01"), end_date: day("2026-12-31"), rent_amount: 400, billing_period_months: 1, currency: "USD", ...at });
    await add("lease_tenant", { id: hexId(0x5001 + i), company_id: companyId, lease_id: LEASE[key], tenant_id: TENANT[key], role: "PRIMARY", ...at });
  }
  // The Owner's Unit pays 10% of its rent for the service.
  await add("ownership", { id: UNIT.owned, company_id: C, unit_id: UNIT.owned, owner_id: OWNER.id, person_id: hexId(0x3999), start_date: day("2025-01-01"), is_active: true, occupancy_type: "RENTAL", ...at });
  await add("pm_management_mandates", { id: UNIT.owned, company_id: C, unit_id: UNIT.owned, ownership_id: UNIT.owned, representative_owner_user_id: OWNER.id, representative_person_id: hexId(0x3999), start_date: day("2025-01-01"), is_active: true, ...at });
  await add("unit_fee_settings", { id: UNIT.owned, company_id: C, unit_id: UNIT.owned, mandate_id: UNIT.owned, service_fee_type: "PERCENTAGE", service_fee_value: 10, ...at });
  for (const [key, month, rent, paid] of [["sep", "09", 390, 0], ["oct", "10", 380, 380], ["nov", "11", 410, 410], ["dec", "12", 400, 0]] as const) {
    await add("rent_schedule", { id: PERIOD[key], company_id: C, lease_id: LEASE.owned, period_start_date: day(`2026-${month}-01`), period_end_date: day(`2026-${month}-30`), due_date: day(`2026-${month}-05`), expected_amount: rent, paid_amount: paid, status: paid ? "PAID" : "OVERDUE", ...at });
  }
  await add("account", { id: CASH.bank, company_id: C, name: "Main bank", type: "BANK", balance: 0, ...at });
  await add("account", { id: CASH.mobile, company_id: C, name: "EVC wallet", type: "MOBILE_MONEY", balance: 0, ...at });
  await add("account", { id: CASH.empty, company_id: C, name: "Petty cash", type: "ASSET", balance: 0, ...at });
  await add("account", { id: CASH.foreign, company_id: D, name: "Other bank", type: "BANK", balance: 0, ...at });
  for (const company of [C, D]) await add("document_number_counter", { id: company, company_id: company, kind: "RECEIPT", period: "2026", last_number: 0, ...at });
  await add("payment_method", { id: METHOD.bank, company_id: C, name: "Bank transfer", ...at });
  await add("payment_method", { id: METHOD.waafi, company_id: C, name: "WaafiPay", ...at });
  await add("payment_method", { id: METHOD.foreign, company_id: D, name: "Bank transfer", ...at });
  for (const [id, key, month, rent, deposit, water, power, extra] of [
    [INVOICE.due, "owned", "12", 400, 300, 25.5, 14.5, {}],
    [INVOICE.company, "company", "12", 250.5, 0, 0, 0, {}],
    [INVOICE.cash, "owned", "11", 410, 100, 0, 0, {}],
    [INVOICE.waafi, "owned", "10", 380, 0, 0, 0, {}],
    [INVOICE.waiting, "owned", "09", 390, 0, 0, 0, {}],
    [INVOICE.cancelled, "owned", "08", 90, 0, 0, 0, { status: "CANCELLED" }],
    [INVOICE.offline, "company", "11", 240, 0, 0, 0, { allow_waafi_pay: false }],
    [INVOICE.bakara, "bakara", "12", 270, 0, 0, 0, {}],
    [INVOICE.foreign, "foreign", "12", 260, 0, 0, 0, {}],
    // Power only, all of it the Supplier's share: 526.5 units at the Utility Provider's buying rate of 0.40.
    [INVOICE.power, "company", "12", 0, 0, 0, 210.6, {}],
  ] as const) {
    const total = rent + deposit + water + power;
    await add("invoice", {
      id, company_id: key === "foreign" ? D : C, invoice_number: `T-${id.slice(-4)}`, lease_id: LEASE[key], unit_id: UNIT[key], tenant_id: TENANT[key], building_id: key === "foreign" ? D_BUILDING : key === "bakara" ? BAKARA : HODAN,
      rent_amount: rent, security_deposit_amount: deposit, includes_security_deposit: deposit > 0, water_amount: water, electricity_amount: power, total_amount: total, balance: total, status: "OVERDUE",
      invoice_date: day(`2026-${month}-01`), due_date: day(`2026-${month}-05`), period_start_date: day(`2026-${month}-01`), period_end_date: day(`2026-${month}-28`), ...extra, ...at,
    });
  }

  await add("supplier", { id: SUPPLIER, company_id: C, name: "Juba Repairs", ...at });
  await add("utility_company", { id: PROVIDER, company_id: C, name: "Own power", type: "ELECTRICITY", is_own_company_utility: true, buying_rate: 0.4, supplier_id: SUPPLIER, ...at });
  await add("utility_charge", { id: hexId(0x700b), company_id: C, unit_id: UNIT.company, lease_id: LEASE.company, tenant_id: TENANT.company, utility_company_id: PROVIDER, invoice_id: INVOICE.power, type: "ELECTRICITY", period_start: day("2026-12-01"), period_end: day("2026-12-28"), units_used: 526.5, rate_per_unit: 0.4, amount: 210.6, ...at });

  const prisma = await db();
  const { recordPaymentInBooks, syncInvoiceBooks } = await import("@/services/financial/rent-postings.service");
  const { postCashAndBank } = await import("@/services/financial/cash-and-bank-posting.service");
  const { ensureChartOfAccounts } = await import("@/services/books/books.service");
  for (const company of [C, D]) await ensureChartOfAccounts(prisma, company);
  const pay = async (id: string, companyId: string, invoiceId: string, key: keyof typeof UNIT, amount: number, accountId: string, paymentMethodId: string, month: string, extra: object = {}) =>
    prisma.$transaction(async (tx) => {
      const payment = await tx.financialPayment.create({
        data: { id, companyId, invoiceId, tenantId: TENANT[key], unitId: UNIT[key], leaseId: LEASE[key], amount, billedAmount: amount, allocatedRent: amount, receiptNumber: `T-${id.slice(-4)}`, paymentMonth: `2026-${month}`, paidAt: day(`2026-${month}-05`), accountId, paymentMethodId, ...extra },
      });
      await postCashAndBank(tx, { companyId, entries: [{ accountId, type: "CREDIT", amount }], referenceType: "PAYMENT", referenceId: id });
      await recordPaymentInBooks(tx, { companyId, payment, allocation: { RENT: amount, SECURITY_DEPOSIT: 0, WATER: 0, ELECTRICITY: 0, WASTE: 0 } });
    });
  await prisma.$transaction(async (tx) => {
    for (const [key, invoiceId] of Object.entries(INVOICE)) if (key !== "cancelled") await syncInvoiceBooks(tx, { companyId: key === "foreign" ? D : C, invoiceId });
  });
  await pay(PAYMENT.waafi, C, INVOICE.waafi, "owned", 380, CASH.mobile, METHOD.waafi, "10", { gatewayReference: REF.waafi });
  await pay(PAYMENT.cash, C, INVOICE.cash, "owned", 410, CASH.bank, METHOD.bank, "11");
  await pay(PAYMENT.foreign, D, INVOICE.foreign, "foreign", 60, CASH.foreign, METHOD.foreign, "12");
  await pay(PAYMENT.bakara, C, INVOICE.bakara, "bakara", 70, CASH.bank, METHOD.bank, "12");
  await pay(PAYMENT.cancelled, C, INVOICE.offline, "company", 35, CASH.bank, METHOD.bank, "11");
  await pay(PAYMENT.bakaraCancelled, C, INVOICE.bakara, "bakara", 45, CASH.bank, METHOD.bank, "12");
  const { cancelPaymentRecord } = await import("@/services/financial/payment-delete.service");
  for (const id of [PAYMENT.cancelled, PAYMENT.bakaraCancelled]) await cancelPaymentRecord(C, id, { reason: "Typed twice", cancelledById: ADMIN.id, byAdministrator: true });

  // Online payment, and what WaafiPay was already asked.
  const secrets = { api_key_encrypted: encryptSmsSecret(API_KEY), webhook_signing_secret_encrypted: encryptSmsSecret(CALLBACK.signing), api_url: app.waafi.url };
  await add("company_waafipay_settings", { id: C, company_id: C, merchant_uid: "M-C", api_user_id: "user-c", default_account_id: CASH.mobile, webhook_secret: CALLBACK.token, ...secrets, ...at });
  await add("company_waafipay_settings", { id: D, company_id: D, merchant_uid: "M-D", api_user_id: "user-d", default_account_id: CASH.foreign, webhook_secret: "callback-token-of-d", ...secrets, ...at });
  await add("platform_integration_settings", { id: C, waafi_enabled: true, merchant_uid: "M-P", api_user_id: "user-p", webhook_secret: CALLBACK.platform, ...secrets, ...at });
  const asked = { phone: "252615550101", currency: "USD", updated_at: NOW };
  await add("waafipay_transactions", { id: hexId(0x7201), company_id: C, reference_id: REF.waafi, invoice_id: INVOICE.waafi, tenant_id: TENANT.owned, amount: 380, status: "COMPLETED", response_code: "2001", financial_payment_id: PAYMENT.waafi, raw_response: { responseCode: "2001", params: { state: "APPROVED", transactionId: "waafi-tx-0" } }, ...asked });
  // Round 3: WaafiPay has answered it (the payer has not yet), so it may be cancelled.
  await add("waafipay_transactions", { id: hexId(0x7202), company_id: C, reference_id: REF.waiting, invoice_id: INVOICE.waiting, tenant_id: TENANT.owned, amount: 390, status: "PENDING", response_code: "2001", raw_response: { responseCode: "2001", params: { state: "PENDING" } }, ...asked });
  // Round 2: an attempt being checked with WaafiPay (no answer within every limit), and its alarm. On the Invoice not paid
  // online, so that no other case meets it: paying that Invoice is refused before any attempt is looked at.
  await add("waafipay_transactions", { id: hexId(0x7204), company_id: C, reference_id: REF.checking, invoice_id: INVOICE.offline, tenant_id: TENANT.company, amount: 240, status: "PENDING", response_msg: "We are checking this payment with WaafiPay. Do not pay again.", outcome_unknown_at: NOW, ...asked });
  await add("posting_failure", { id: hexId(0x7205), company_id: C, operation: "WAAFI_APPROVED_NOT_RECORDED", source_type: "WAAFI_PAY_TRANSACTION", source_id: REF.checking, error_name: "OUTCOME_UNKNOWN", error_message: "No answer from WaafiPay", created_at: NOW });
  // Each on a day of its own: the platform's list of payments is sorted by it alone.
  await add("platform_payment", { id: PLATFORM_PAYMENT.asked, company_id: C, type: "SUBSCRIPTION", amount: 49.5, status: "PENDING", method: "MANUAL", created_at: day("2026-12-06"), ...at });
  await add("platform_payment", { id: PLATFORM_PAYMENT.waafi, company_id: C, type: "SUBSCRIPTION", amount: 49.5, status: "PENDING", method: "WAAFIPAY", reference_id: REF.platform, created_at: day("2026-12-08"), ...at });
  await add("platform_waafipay_transactions", { id: hexId(0x7203), company_id: C, reference_id: REF.platform, amount: 49.5, payment_id: PLATFORM_PAYMENT.waafi, status: "PROCESSING", ...asked });
  // Round 3: Company D's platform attempt whose answer is not known (D has no plan, so no charge case meets it).
  await add("platform_payment", { id: PLATFORM_PAYMENT.checking, company_id: D, type: "SUBSCRIPTION", amount: 49.5, status: "PENDING", method: "WAAFIPAY", reference_id: REF.platformChecking, created_at: day("2026-11-28"), ...at });
  await add("platform_waafipay_transactions", { id: hexId(0x7206), company_id: D, reference_id: REF.platformChecking, amount: 49.5, payment_id: PLATFORM_PAYMENT.checking, status: "PENDING", outcome_unknown_at: NOW, ...asked });
  // For the reads: a payment that bought C's membership, at a promo code's discount, and one of a Company with no plan.
  await add("promo_code", { id: PROMO, code: "TENOFF", discount_type: "PERCENTAGE", discount_value: 10, scope: "ALL", is_active: true, created_at: day("2026-11-01"), ...at });
  await add("platform_payment", { id: PLATFORM_PAYMENT.paid, company_id: C, type: "SETUP", amount: 90, discount_amount: 9, promo_code_id: PROMO, status: "PAID", method: "MANUAL", reference_id: 'slip 12, "Salaam"', membership_id: MEMBERSHIP, completed_at: day("2026-11-21"), created_at: day("2026-11-20"), ...at });
  await add("platform_payment", { id: PLATFORM_PAYMENT.once, company_id: S, type: "ONE_TIME", amount: 15.25, status: "PAID", method: "OTHER", notes: "Training", completed_at: day("2026-11-25"), created_at: day("2026-11-25"), ...at });
  await add("company_sms_settings", { id: C, company_id: C, username: "hamar", api_password_encrypted: encryptSmsSecret("stand-in"), sender_id: "HAMAR", dlr_webhook_secret: CALLBACK.dlr, ...at });
  await add("company_sms_settings", { id: D, company_id: D, username: "banadir", api_password_encrypted: encryptSmsSecret("stand-in"), sender_id: "BANADIR", dlr_webhook_secret: "delivery-token-of-d", ...at });
  await add("sms_message", { id: hexId(0x9401), company_id: C, to_phone: "252615550101", body: "Rent is due", sender_id: "HAMAR", status: "SENT", provider_message_id: "sms-1", created_by_id: ADMIN.id });

  // Owner Invoices: 60 owed, and 45 paid into the bank.
  const owners = await import("@/services/owner-invoice/owner-invoice.service");
  const charge = async (month: string, rate: number) => (await owners.createOwnerInvoice({ companyId: C, ownerId: OWNER.id, month, invoiceDate: day(`${month}-01`), lines: [{ unitId: UNIT.owned, rate }], scope: null })).id;
  made.ownerInvoice = await charge("2026-12", 60);
  made.ownerInvoicePaid = await charge("2026-11", 45);
  made.ownerPayment = (await owners.recordOwnerInvoicePayment({ companyId: C, invoiceId: made.ownerInvoicePaid, amount: 45, source: "ACCOUNT", accountId: CASH.bank, paymentMethodId: METHOD.bank, paidAt: day("2026-11-10"), scope: null })).id;
  // For the reads: a payment taken and cancelled again, one of an Owner of the other Building, and one of another Company.
  const paid = async (owner: Actor, unitId: string, month: string, rate: number, accountId: string, paymentMethodId: string) => {
    const companyId = owner.companyId!;
    const invoice = await owners.createOwnerInvoice({ companyId, ownerId: owner.id, month, invoiceDate: day(`${month}-01`), lines: [{ unitId, rate }], scope: null });
    return (await owners.recordOwnerInvoicePayment({ companyId, invoiceId: invoice.id, amount: rate, source: "ACCOUNT", accountId, paymentMethodId, reference: `ref-${rate}`, paidAt: day(`${month}-12`), scope: null })).id;
  };
  for (const [owner, unitId] of [[BAKARA_OWNER, UNIT.bakara], [D_OWNER, UNIT.foreign]] as const) {
    await add("core_persons", { id: owner.id, company_id: owner.companyId, user_id: owner.id, kind: "INDIVIDUAL", origin: "RECORDED", name: owner.name, ...at });
    await add("ownership", { id: unitId, company_id: owner.companyId, unit_id: unitId, owner_id: owner.id, person_id: owner.id, start_date: day("2025-01-01"), is_active: true, occupancy_type: "RENTAL", ...at });
    await add("pm_management_mandates", { id: unitId, company_id: owner.companyId, unit_id: unitId, ownership_id: unitId, representative_owner_user_id: owner.id, representative_person_id: owner.id, start_date: day("2025-01-01"), is_active: true, ...at });
  }
  made.ownerPaymentCancelled = await paid(OWNER, UNIT.owned, "2026-10", 12.5, CASH.bank, METHOD.bank);
  await owners.cancelOwnerInvoicePayment({ companyId: C, paymentId: made.ownerPaymentCancelled, reason: "Typed twice", userId: ADMIN.id, scope: null });
  made.ownerPaymentBakara = await paid(BAKARA_OWNER, UNIT.bakara, "2026-11", 27.5, CASH.bank, METHOD.bank);
  made.ownerPaymentForeign = await paid(D_OWNER, UNIT.foreign, "2026-11", 21, CASH.foreign, METHOD.foreign);

  // What the Company owes: a Supplier (120.40, and 30 paid) and the power company (210.60, and 75 paid).
  await add("expense_category", { id: CATEGORY, company_id: C, name: "Repairs", ...at });
  const suppliers = await import("@/services/supplier/supplier-bill.service");
  const bulk = await import("@/services/utility/bulk-utility-bill.service");
  await prisma.$transaction(async (tx) => {
    const bill = async (amount: number) => (await suppliers.createSupplierBillTx(tx, { companyId: C, supplierId: SUPPLIER, bill: { description: "Pump repair", amount, categoryId: CATEGORY, billDate: "2026-12-01", buildingId: HODAN } })).id;
    made.bill = await bill(120.4);
    made.billPaid = await bill(30);
    made.billPayment = (await suppliers.recordSupplierPaymentTx(tx, { companyId: C, billId: made.billPaid, amount: 30, accountId: CASH.bank, paymentMethodId: METHOD.bank, paidAt: day("2026-12-02") })).id;
    const power = async (month: string, totalAmount: number) => (await bulk.createBulkUtilityBillTx(tx, { companyId: C, utilityCompanyId: PROVIDER, buildingId: HODAN, bill: { periodStart: day(`${month}-01`), periodEnd: day(`${month}-28`), usage: 500, totalAmount, billDate: day("2026-12-01") } })).id;
    made.bulk = await power("2026-11", 210.6);
    made.bulkPaid = await power("2026-10", 75);
    made.bulkPayment = (await bulk.recordBulkUtilityBillPaymentTx(tx, { companyId: C, billId: made.bulkPaid, amount: 75, accountId: CASH.bank, paymentMethodId: METHOD.bank, paidAt: day("2026-12-02") })).id;
  });
  // Amina's Shop Account: 35 on credit.
  await add("pos_sale", { id: SALE, company_id: C, sale_number: "S-1", tenant_id: TENANT.owned, unit_id: UNIT.owned, cashier_id: ADMIN.id, grand_total: 35, amount_paid: 0, amount_owed: 35, payment_status: "CUSTOMER_ACCOUNT", sold_at: day("2026-12-03"), ...at });
  await (await import("@/services/shop/shop-postings.service")).postShopSaleBooks(prisma, { companyId: C, saleId: SALE });
}

// ------------------------------------------------------------------ the requests

/** Rent 180.50, the whole deposit and 20 of water: 500.50 of the 740 the Invoice bills. */
const TENANT_PAYMENT = { invoiceId: INVOICE.due, tenantId: TENANT.owned, amount: 500.5, allocatedRent: 180.5, allocatedDeposit: 300, allocatedWater: 20, paymentMethodId: METHOD.bank, accountId: CASH.bank, paymentMonth: "2026-12", paidAt: "2026-12-10" };
/** With no split asked for, the deposit comes first: 300 of it, then 100 of rent. */
const UNSPLIT = { ...TENANT_PAYMENT, amount: 400, allocatedRent: undefined, allocatedDeposit: undefined, allocatedWater: undefined };
/** All that the company-let Unit's Invoice bills. */
const FULL_PAYMENT = { invoiceId: INVOICE.company, tenantId: TENANT.company, amount: 250.5, paymentMethodId: METHOD.bank, accountId: CASH.bank, paymentMonth: "2026-12", paidAt: "2026-12-10" };
const PHONE = { phone: "0615550101" };
const REASON = { reason: "Typed twice by mistake" };
const FROM_BANK = { accountId: CASH.bank, paymentMethodId: METHOD.bank, paidAt: "2026-12-10" };

/** WaafiPay's signed report on a payment. */
const report = (reference_id: string, status: string, amount: number, event = "authorization") => ({ event, merchant_uid: "M-C", payment: { reference_id, transaction_id: "waafi-tx-9", amount, currency: "USD", status } });
const signed = (eventId: string, secret = CALLBACK.signing, at = NOW): Headers => (raw) => {
  const time = String(Math.floor(at.getTime() / 1000));
  return { "x-webhook-timestamp": time, "x-webhook-event-id": eventId, "x-webhook-signature": createHmac("sha256", secret).update(`${time}.${eventId}.${raw}`).digest("hex") };
};

const FOREIGN_ADMIN = "another Company's admin";
const FOREIGN_MANAGER = "another Company's manager";
const OTHER_BUILDING = "a manager of another Building";
const FOREIGN_TENANT = "another Company's tenant";
const NO_PM_ADMIN = "the admin of a Company whose Property Management is suspended";
const NO_PM_MANAGER = "the manager of a Company whose Property Management is suspended";
/** The module gate's own answer (403 MODULE_DISABLED), before any handler. */
const MODULE_DISABLED = { status: 403, error: "This needs the Property Management module." };
const foreignSays = (error: string, status = 404) => ({ [FOREIGN_ADMIN]: [status, error], [FOREIGN_MANAGER]: [status, error] }) as Record<string, [number, string]>;

/** Rows a payment added to the Owner's ledger. */
const ownerRows = (changes: Changes) => changes.owner_ledger_transaction.added.map((o) => (expect(o.owner_id).toBe(OWNER.id), [o.type, o.amount])).sort();

/** Payments a bulk request must refuse, and the rule it names for each. */
const BULK_REFUSED = [
  ["more than is owed", { ...FULL_PAYMENT, amount: 250.6 }, "Amount exceeds balance due (250.50)"],
  ["a cancelled Invoice", { ...TENANT_PAYMENT, invoiceId: INVOICE.cancelled }, "Cannot record payment on cancelled or fully paid invoice"],
  ["another Company's Invoice", { ...TENANT_PAYMENT, invoiceId: INVOICE.foreign }, "Invoice not found"],
  ["another tenant's Invoice", { ...FULL_PAYMENT, tenantId: TENANT.owned }, "Tenant does not match invoice"],
  ["another Company's account", { ...FULL_PAYMENT, accountId: CASH.foreign }, "Cash & Bank Account not found"],
  ["one Invoice twice", TENANT_PAYMENT, "Duplicate invoice in bulk payload"],
] as const;

const cases: SaveRouteCase[] = [
  {
    route: "POST /financial/payments",
    body: TENANT_PAYMENT,
    status: 201,
    money: true,
    audit: [],
    writes: { financial_payment: "+1", invoice: "~1", rent_schedule: "~1", account: "~1", account_transaction: "+1", document_number_counter: "~1", owner_ledger_transaction: "+2", journal_entry: "+1", journal_line: "+5" },
    strangers: foreignSays("Tenant not found", 400),
    async saved({ changes, actor, app }) {
      expect(changes.financial_payment.added[0]).toMatchObject({ company_id: C, invoice_id: INVOICE.due, tenant_id: TENANT.owned, amount: 500.5, allocated_rent: 180.5, allocated_deposit: 300, allocated_water: 20, allocated_electricity: 0, status: "PARTIAL", payment_month: "2026-12", recorded_by_id: actor!.id });
      expect(changes.invoice.changed[0].after).toMatchObject({ id: INVOICE.due, paid_amount: 500.5, balance: 239.5, status: "PARTIALLY_PAID" });
      expect(changes.rent_schedule.changed[0].after).toMatchObject({ id: PERIOD.dec, paid_amount: 180.5 });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "CREDIT", amount: 500.5 });
      expect(ownerRows(changes)).toEqual([["RENT_INCOME", 180.5], ["SERVICE_FEE", 18.05]]);
      expect(await booked(app, changes)).toEqual({ PAYMENT: ["Cash & Bank 500.5", "OWNER_FUNDS_PAYABLE -162.45", "RENT_RECEIVABLE -500.5", "SERVICE_FEE_INCOME -18.05", "UNCOLLECTED_OWNER_RENT 180.5"] });
    },
    refuses: [
      { why: "an amount of nothing", body: { ...TENANT_PAYMENT, amount: 0 }, status: 400, error: '{"amount":["Too small: expected number to be >0"]}' },
      { why: "a negative amount", body: { ...TENANT_PAYMENT, amount: -5 }, status: 400, error: '{"amount":["Too small: expected number to be >0"]}' },
      { why: "no Invoice", body: { ...TENANT_PAYMENT, invoiceId: undefined }, status: 400, error: '{"invoiceId":["Invalid input: expected string, received undefined"]}' },
      { why: "more than is owed", body: { ...FULL_PAYMENT, amount: 250.6 }, status: 400, error: "Payment exceeds what the invoice still owes (250.50)" },
      { why: "more deposit than is owed", body: { ...TENANT_PAYMENT, allocatedRent: 170.5, allocatedDeposit: 310 }, status: 400, error: "Security deposit allocation exceeds remaining security deposit due (300.00)" },
      { why: "parts that do not add up", body: { ...TENANT_PAYMENT, allocatedRent: 180 }, status: 400, error: "Allocation must equal payment amount (500.50)" },
      { why: "a cancelled Invoice", body: { ...TENANT_PAYMENT, invoiceId: INVOICE.cancelled }, status: 400, error: "Cannot record payment on cancelled or fully paid invoice" },
      { why: "another Company's Invoice", body: { ...TENANT_PAYMENT, invoiceId: INVOICE.foreign }, status: 400, error: "Invoice not found" },
      { why: "another Company's account", body: { ...TENANT_PAYMENT, accountId: CASH.foreign }, status: 400, error: "Cash & Bank Account not found" },
      { why: "another Company's payment method", body: { ...TENANT_PAYMENT, paymentMethodId: METHOD.foreign }, status: 400, error: "Payment method not found" },
      { why: "another Unit", body: { ...TENANT_PAYMENT, unitId: UNIT.company }, status: 400, error: "Unit does not match invoice" },
      { why: "a receipt number in use", body: { ...TENANT_PAYMENT, receiptNumber: "T-7101" }, status: 409, error: "This receipt number is already used. Leave it empty to get the next number." },
      { why: "an Invoice of another Building", body: { ...TENANT_PAYMENT, invoiceId: INVOICE.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
      { why: "a Tenant of another Building", body: { ...TENANT_PAYMENT, tenantId: TENANT.bakara }, status: 403, error: "Tenant is not in your assigned buildings", mounts: ["manager"] },
      { why: "a Lease of another Building", body: { ...TENANT_PAYMENT, leaseId: LEASE.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  },
  {
    route: "POST /financial/payments/bulk",
    body: { payments: [UNSPLIT, FULL_PAYMENT] },
    status: 201,
    money: true,
    audit: [],
    writes: { financial_payment: "+2", invoice: "~2", rent_schedule: "~1", account: "~1", account_transaction: "+2", document_number_counter: "~1", owner_ledger_transaction: "+2", journal_entry: "+2", journal_line: "+7" },
    strangers: { ...foreignSays("Bulk payment validation failed", 400), [OTHER_BUILDING]: [400, "Bulk payment validation failed"] },
    async saved({ changes, app }) {
      expect(changes.financial_payment.added.map((p) => [p.invoice_id, p.amount, p.allocated_rent]).sort()).toEqual([[INVOICE.due, 400, 100], [INVOICE.company, 250.5, 250.5]]);
      expect(Object.fromEntries(changes.invoice.changed.map((i) => [i.after.id, [i.after.paid_amount, i.after.balance, i.after.status]]))).toEqual({ [INVOICE.due]: [400, 340, "PARTIALLY_PAID"], [INVOICE.company]: [250.5, 0, "PAID"] });
      expect(changes.account_transaction.added.map((m) => [m.account_id, m.type, m.amount]).sort()).toEqual([[CASH.bank, "CREDIT", 250.5], [CASH.bank, "CREDIT", 400]]);
      expect(ownerRows(changes)).toEqual([["RENT_INCOME", 100], ["SERVICE_FEE", 10]]);
      expect(await booked(app, changes)).toEqual({ PAYMENT: ["Cash & Bank 250.5", "RENT_RECEIVABLE -250.5"], "PAYMENT 2": ["Cash & Bank 400", "OWNER_FUNDS_PAYABLE -90", "RENT_RECEIVABLE -400", "SERVICE_FEE_INCOME -10", "UNCOLLECTED_OWNER_RENT 100"] });
    },
    refuses: [
      { why: "no payment", body: { payments: [] }, status: 400, error: '{"payments":["Too small: expected array to have >=1 items"]}' },
      { why: "an amount of nothing", body: { payments: [FULL_PAYMENT, { ...TENANT_PAYMENT, amount: 0 }] }, status: 400, error: '{"payments":["Too small: expected number to be >0"]}' },
      // Each beside a good payment, which must not be taken either. Which row and which rule: `also`, below.
      { why: "an Invoice of another Building", body: { payments: [TENANT_PAYMENT, { ...FULL_PAYMENT, invoiceId: INVOICE.bakara, tenantId: TENANT.bakara, amount: 10 }] }, status: 400, error: "Bulk payment validation failed", mounts: ["manager"] },
      { why: "a Lease of another Building", body: { payments: [{ ...TENANT_PAYMENT, leaseId: LEASE.bakara }] }, status: 400, error: "Bulk payment validation failed", mounts: ["manager"] },
      ...BULK_REFUSED.map(([why, body]) => ({ why, body: { payments: [TENANT_PAYMENT, body] }, status: 400, error: "Bulk payment validation failed" })),
    ],
  },
  ...(["DELETE /financial/payments/:paymentId", "POST /financial/payments/:paymentId/cancel"] as const).map((route): SaveRouteCase => ({
    route,
    params: { paymentId: PAYMENT.cash },
    body: REASON,
    status: 200,
    money: true,
    audit: { action: "DELETE", entity_type: "PAYMENT", entity_id: PAYMENT.cash, company_id: null },
    writes: { financial_payment: "~1", invoice: "~1", rent_schedule: "~1", account: "~1", account_transaction: "+1", owner_ledger_transaction: "~2", journal_entry: "+1 ~1", journal_line: "+5" },
    async saved({ changes, actor, app }) {
      expect(changes.financial_payment.changed[0].after).toMatchObject({ id: PAYMENT.cash, is_deleted: true, cancel_reason: REASON.reason, cancelled_by_id: actor!.id });
      expect(changes.invoice.changed[0].after).toMatchObject({ id: INVOICE.cash, paid_amount: 0, balance: 510 });
      expect(changes.rent_schedule.changed[0].after).toMatchObject({ id: PERIOD.nov, paid_amount: 0 });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 410 });
      expect(await booked(app, changes)).toEqual({ PAYMENT: ["Cash & Bank -410", "OWNER_FUNDS_PAYABLE 369", "RENT_RECEIVABLE 410", "SERVICE_FEE_INCOME 41", "UNCOLLECTED_OWNER_RENT -410"] });
    },
    refuses: [
      { why: "no reason", body: {}, status: 400, error: "Give a reason for cancelling this payment" },
      { why: "another Company's payment", params: { paymentId: PAYMENT.foreign }, status: 404, error: "Payment not found" },
      { why: "a payment of another Building", params: { paymentId: PAYMENT.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
      { why: "a payment WaafiPay took", params: { paymentId: PAYMENT.waafi }, status: 409, error: "WaafiPay gateway payments cannot be cancelled. Use Refund WaafiPay instead so the gateway and ledger stay in sync." },
    ],
  })),
  {
    route: "POST /financial/payments/:paymentId/send-receipt",
    params: { paymentId: PAYMENT.cash },
    body: { channels: ["sms"] },
    status: 200,
    audit: [],
    writes: { sms_message: "+1", outbound_message: "+1", email_templates: "+3" }, // the Company's templates are made at the first message
    strangers: { [FOREIGN_ADMIN]: null, [FOREIGN_MANAGER]: null },
    saved({ changes, app }) {
      expect(changes.sms_message.added[0]).toMatchObject({ company_id: C, to_phone: "252615550101", status: "SENT" });
      expect(app.sent).toHaveLength(1);
      expect(app.sent[0].message).toContain("410");
      expect(changes.outbound_message.added[0]).toMatchObject({ company_id: C, channel: "SMS", to: "252615550101", body: app.sent[0].message, status: "SENT", error: null, provider_message_id: changes.sms_message.added[0].provider_message_id });
    },
    refuses: [{ why: "no channel", body: { channels: [] }, status: 400, error: '{"channels":["Too small: expected array to have >=1 items"]}' }],
  },
  {
    route: "POST /financial/payments/:paymentId/refund-waafi",
    params: { paymentId: PAYMENT.waafi },
    body: {},
    status: 200,
    money: true,
    audit: [],
    // The Owner's two rows are undone, and the balance after each of the two rows that follow them is worked out again.
    writes: { financial_payment: "~1", waafipay_transactions: "~1", invoice: "~1", rent_schedule: "~1", account: "~1", account_transaction: "+1", owner_ledger_transaction: "~4", journal_entry: "+1 ~1", journal_line: "+5" },
    async saved({ changes, app }) {
      expect(app.waafi.asked).toMatchObject([{ service: "API_REVERSAL", params: { merchantUid: "M-C", transactionId: "waafi-tx-0" } }]);
      expect(changes.financial_payment.changed[0].after).toMatchObject({ id: PAYMENT.waafi, status: "REFUNDED", is_deleted: false });
      expect(changes.waafipay_transactions.changed[0].after).toMatchObject({ reference_id: REF.waafi, status: "REFUNDED" });
      expect(changes.invoice.changed[0].after).toMatchObject({ id: INVOICE.waafi, paid_amount: 0, balance: 380 });
      expect(changes.rent_schedule.changed[0].after).toMatchObject({ id: PERIOD.oct, paid_amount: 0 });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.mobile, type: "DEBIT", amount: 380 });
      expect(await booked(app, changes)).toEqual({ PAYMENT: ["Cash & Bank -380", "OWNER_FUNDS_PAYABLE 342", "RENT_RECEIVABLE 380", "SERVICE_FEE_INCOME 38", "UNCOLLECTED_OWNER_RENT -380"] });
    },
    refuses: [
      { why: "an amount of nothing", body: { amount: 0 }, status: 400, error: '{"amount":["Too small: expected number to be >0"]}' },
      { why: "more than was paid", body: { amount: 380.01 }, status: 400, error: "Refund amount cannot exceed the paid amount" },
      { why: "a payment WaafiPay did not take", params: { paymentId: PAYMENT.cash }, status: 400, error: "Only WaafiPay payments can be refunded" },
      { why: "another Company's payment", params: { paymentId: PAYMENT.foreign }, status: 404, error: "Payment not found" },
    ],
  },
  {
    route: "POST /accounting/payments/:paymentId/split",
    mounts: ["admin"],
    params: { paymentId: PAYMENT.cash },
    body: { RENT: 310, SECURITY_DEPOSIT: 100 },
    status: 200,
    money: true,
    audit: [],
    notCovered: /^rent period /,
    writes: { financial_payment: "~1", owner_ledger_transaction: "+2 ~2", journal_entry: "+2 ~1", journal_line: "+10" },
    strangers: foreignSays("Payment not found", 400),
    async saved({ changes, app }) {
      expect(changes.financial_payment.changed[0].after).toMatchObject({ id: PAYMENT.cash, amount: 410, allocated_rent: 310, allocated_deposit: 100 });
      expect(ownerRows(changes)).toEqual([["RENT_INCOME", 310], ["SERVICE_FEE", 31]]);
      expect(await booked(app, changes)).toEqual({ PAYMENT: ["Cash & Bank -410", "OWNER_FUNDS_PAYABLE 369", "RENT_RECEIVABLE 410", "SERVICE_FEE_INCOME 41", "UNCOLLECTED_OWNER_RENT -410"], "PAYMENT 2": ["Cash & Bank 410", "OWNER_FUNDS_PAYABLE -279", "RENT_RECEIVABLE -410", "SERVICE_FEE_INCOME -31", "UNCOLLECTED_OWNER_RENT 310"] });
    },
    refuses: [
      { why: "parts that do not add up", body: { RENT: 300, SECURITY_DEPOSIT: 100 }, status: 400, error: "The parts add up to 400.00; they must add up to the Payment's 410.00" },
      { why: "more deposit than was billed", body: { RENT: 300, SECURITY_DEPOSIT: 110 }, status: 400, error: "Security deposit would still be paid 110.00 of 100.00 billed on T-7003. Change this or another Payment's split." },
      { why: "another Company's payment", params: { paymentId: PAYMENT.foreign }, status: 400, error: "Payment not found" },
    ],
  },
  ...(["staff", "tenant"] as const).map((who): SaveRouteCase => ({
    route: who === "tenant" ? "POST /invoices/:invoiceId/pay-waafi" : "POST /financial/invoices/:invoiceId/pay-waafi",
    mounts: who === "tenant" ? ["tenant"] : ["admin", "manager"],
    params: { invoiceId: INVOICE.due },
    body: { ...PHONE, amount: 420.5 },
    status: 200,
    money: true,
    audit: [],
    writes: { waafipay_transactions: "+1", financial_payment: "+1", invoice: "~1", rent_schedule: "~1", account: "~1", account_transaction: "+1", document_number_counter: "~1", owner_ledger_transaction: "+2", journal_entry: "+1", journal_line: "+5" },
    strangers: foreignSays("Invoice not found"),
    async saved({ changes, answer, actor, app }) {
      const [tx] = changes.waafipay_transactions.added;
      const [payment] = changes.financial_payment.added;
      expect(answer.body).toMatchObject({ success: true, data: { status: "COMPLETED", referenceId: tx.reference_id, financialPaymentId: payment.id } });
      expect(app.waafi.asked).toMatchObject([{ service: "API_PURCHASE", params: { merchantUid: "M-C", apiKey: API_KEY, payerInfo: { accountNo: "252615550101" }, transactionInfo: { referenceId: tx.reference_id, amount: 420.5, currency: "USD" } } }]);
      expect(tx).toMatchObject({ company_id: C, invoice_id: INVOICE.due, tenant_id: TENANT.owned, amount: 420.5, status: "COMPLETED", financial_payment_id: payment.id, initiated_by_user_id: actor!.id });
      expect(payment).toMatchObject({ amount: 420.5, allocated_deposit: 300, allocated_rent: 120.5, gateway_reference: tx.reference_id, payment_method_id: METHOD.waafi, account_id: CASH.mobile });
      expect(changes.invoice.changed[0].after).toMatchObject({ id: INVOICE.due, paid_amount: 420.5, balance: 319.5, status: "PARTIALLY_PAID" });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.mobile, type: "CREDIT", amount: 420.5 });
      expect(ownerRows(changes)).toEqual([["RENT_INCOME", 120.5], ["SERVICE_FEE", 12.05]]);
      expect(answer.text).not.toContain(API_KEY);
      expect(await booked(app, changes)).toEqual({ PAYMENT: ["Cash & Bank 420.5", "OWNER_FUNDS_PAYABLE -108.45", "RENT_RECEIVABLE -420.5", "SERVICE_FEE_INCOME -12.05", "UNCOLLECTED_OWNER_RENT 120.5"] });
    },
    refuses: [
      { why: "no phone", body: {}, status: 400, error: '{"phone":["Invalid input: expected string, received undefined"]}' },
      { why: "an amount of nothing", body: { ...PHONE, amount: 0 }, status: 400, error: '{"amount":["Too small: expected number to be >0"]}' },
      { why: "a cancelled Invoice", params: { invoiceId: INVOICE.cancelled }, status: 400, error: "This invoice cannot accept payments" },
      { why: "a paid Invoice", params: { invoiceId: INVOICE.waafi }, status: 400, error: "This invoice cannot accept payments" },
      { why: "an Invoice the payer is being asked for", params: { invoiceId: INVOICE.waiting }, status: 409, error: "A payment is already in progress for this invoice. Wait for the customer to approve, or cancel the pending attempt and try again." },
      { why: "another Company's Invoice", params: { invoiceId: INVOICE.foreign }, status: 404, error: "Invoice not found" },
      ...(who === "staff" ? [{ why: "an Invoice of another Building", params: { invoiceId: INVOICE.bakara }, status: 403, error: "Building not in your assignments", mounts: ["manager" as const] }] : []),
      ...(who === "tenant" ? [{ why: "another tenant's Invoice", params: { invoiceId: INVOICE.company }, status: 404, error: "Invoice not found" }] : [{ why: "an Invoice not paid online", params: { invoiceId: INVOICE.offline }, status: 400, error: "Online payment is not enabled for this invoice" }]),
    ],
  })),
  ...(["staff", "tenant"] as const).map((who): SaveRouteCase => ({
    route: who === "tenant" ? "POST /invoices/:invoiceId/waafi-cancel/:referenceId" : "POST /financial/invoices/:invoiceId/waafi-cancel/:referenceId",
    mounts: who === "tenant" ? ["tenant"] : ["admin", "manager"],
    params: { invoiceId: INVOICE.waiting, referenceId: REF.waiting },
    status: 200,
    audit: [],
    writes: { waafipay_transactions: "~1" },
    strangers: { ...foreignSays("Payment transaction not found"), [FOREIGN_TENANT]: [404, "Payment transaction not found"] },
    saved({ changes, answer }) {
      expect(answer.body?.data).toEqual({ referenceId: REF.waiting, status: "CANCELLED" });
      expect(changes.waafipay_transactions.changed[0].after).toMatchObject({ reference_id: REF.waiting, status: "CANCELLED", response_code: "5306", financial_payment_id: null });
    },
    refuses: [
      { why: "a reference that does not exist", params: { referenceId: "INV-NONE" }, status: 404, error: "Payment transaction not found" },
      { why: "another Invoice's reference", params: { referenceId: REF.waafi }, status: 404, error: "Payment transaction not found" },
    ],
  })),
  {
    // Round 2: settle with WaafiPay. Administrators only: on the manager's mount the handler refuses the sender itself.
    route: "POST /financial/invoices/:invoiceId/waafi-settle/:referenceId",
    mounts: ["admin"],
    params: { invoiceId: INVOICE.offline, referenceId: REF.checking },
    body: { outcome: "NOT_TAKEN", reason: "Nothing in WaafiPay's portal" },
    status: 200,
    audit: { action: "WAAFIPAY_SETTLED", entity_type: "WaafiPayTransaction", entity_id: REF.checking, user_id: ADMIN.id },
    writes: { waafipay_transactions: "~1", books_alarm_seen: "+1" },
    strangers: foreignSays("Payment transaction not found"),
    saved({ changes, answer }) {
      expect(answer.body?.data).toMatchObject({ referenceId: REF.checking, status: "FAILED" });
      expect(changes.waafipay_transactions.changed[0].after).toMatchObject({ reference_id: REF.checking, status: "FAILED", financial_payment_id: null });
      expect(changes.books_alarm_seen.added[0]).toMatchObject({ source: "POSTING_FAILURE", alarm_id: hexId(0x7205), company_id: C, seen_by_id: ADMIN.id });
    },
    refuses: [
      { why: "money taken with no WaafiPay transaction number", body: { outcome: "TAKEN", reason: "Seen in the portal" }, status: 400, error: /waafiTransactionId/ },
      { why: "no reason", body: { outcome: "NOT_TAKEN" }, status: 400, error: /reason/ },
      { why: "an attempt WaafiPay may still answer", params: { invoiceId: INVOICE.waiting, referenceId: REF.waiting }, status: 409, error: /WaafiPay may still answer this payment/ },
      { why: "another Invoice's reference", params: { referenceId: REF.waafi }, status: 404, error: "Payment transaction not found" },
    ],
  },
  {
    route: "POST /financial/invoices/:invoiceId/waafi-settle/:referenceId",
    mounts: ["manager"],
    params: { invoiceId: INVOICE.offline, referenceId: REF.checking },
    body: { outcome: "NOT_TAKEN", reason: "Nothing in WaafiPay's portal" },
    status: 403,
    audit: [],
    writes: {},
    strangers: { [FOREIGN_MANAGER]: [403, "Only an administrator can settle a payment with WaafiPay"], [OTHER_BUILDING]: [403, "Only an administrator can settle a payment with WaafiPay"] },
    saved({ answer }) {
      expect(answer.body).toMatchObject({ success: false, error: "Only an administrator can settle a payment with WaafiPay" });
    },
    refuses: [],
  },
  {
    route: "POST /financial/owner-invoices/:ownerInvoiceId/payments",
    params: madeId("ownerInvoiceId", "ownerInvoice"),
    body: { amount: 20.5, source: "OWNER_BALANCE", paidAt: "2026-12-10" },
    status: 201,
    money: true,
    audit: { action: "PAYMENT", company_id: null },
    writes: { owner_invoice: "~1", owner_invoice_payment: "+1", owner_ledger_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: { ...foreignSays("Owner invoice not found"), [OTHER_BUILDING]: [403, "This owner invoice covers units outside your buildings"] },
    async saved({ changes, actor, app }) {
      const [entry] = changes.owner_ledger_transaction.added;
      expect(changes.owner_invoice.changed[0].after).toMatchObject({ id: made.ownerInvoice, paid_amount: 20.5, balance: 39.5, status: "PARTIALLY_PAID" });
      // 410 and 380 of rent, less 10%, is 711.
      expect(entry).toMatchObject({ owner_id: OWNER.id, type: "OWNER_INVOICE_PAYMENT", amount: 20.5, running_balance: 690.5 });
      expect(changes.owner_invoice_payment.added[0]).toMatchObject({ amount: 20.5, source: "OWNER_BALANCE", owner_ledger_transaction_id: entry.id, owner_balance_after: 690.5, recorded_by_id: actor!.id });
      expect(await booked(app, changes)).toEqual({ OWNER_INVOICE_PAYMENT: ["OWNER_FUNDS_PAYABLE 20.5", "OWNER_RECEIVABLE -20.5"] });
    },
    refuses: [
      { why: "an amount of nothing", body: { amount: 0, source: "OWNER_BALANCE" }, status: 400, error: '{"amount":["Amount must be greater than zero"]}' },
      { why: "no account", body: { amount: 10, source: "ACCOUNT" }, status: 400, error: '{"accountId":["Choose a Cash & Bank account"],"paymentMethodId":["Choose a payment method"]}' },
      { why: "more than is owed", body: { amount: 60.01, source: "OWNER_BALANCE" }, status: 400, error: "Amount is more than the $60.00 still owed" },
      { why: "another Company's account", body: { amount: 10, source: "ACCOUNT", accountId: CASH.foreign, paymentMethodId: METHOD.bank }, status: 400, error: "Cash & Bank account not found" },
      { why: "a paid one", params: madeId("ownerInvoiceId", "ownerInvoicePaid"), status: 400, error: "Cannot record a payment on a cancelled or fully paid owner invoice" },
      { why: "one that does not exist", params: { ownerInvoiceId: NOBODY }, status: 404, error: "Owner invoice not found" },
    ],
  },
  {
    route: "POST /financial/owner-invoice-payments/:paymentId/cancel",
    params: madeId("paymentId", "ownerPayment"),
    body: REASON,
    status: 200,
    money: true,
    audit: { company_id: null },
    writes: { owner_invoice: "~1", owner_invoice_payment: "~1", account: "~1", account_transaction: "+1", journal_entry: "+1 ~1", journal_line: "+2" },
    strangers: { ...foreignSays("Owner invoice payment not found"), [OTHER_BUILDING]: [403, "This owner invoice covers units outside your buildings"] },
    async saved({ changes, actor, app }) {
      expect(changes.owner_invoice_payment.changed[0].after).toMatchObject({ id: made.ownerPayment, is_cancelled: true, cancel_reason: REASON.reason, cancelled_by_id: actor!.id });
      expect(changes.owner_invoice.changed[0].after).toMatchObject({ id: made.ownerInvoicePaid, paid_amount: 0, balance: 45 });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 45 });
      expect(await booked(app, changes)).toEqual({ OWNER_INVOICE_PAYMENT: ["Cash & Bank -45", "OWNER_RECEIVABLE 45"] });
    },
    refuses: [
      { why: "no reason", body: {}, status: 400, error: '{"reason":["Invalid input: expected string, received undefined"]}' },
      { why: "one that does not exist", params: { paymentId: NOBODY }, status: 404, error: "Owner invoice payment not found" },
    ],
  },
  {
    route: "POST /financial/owner-invoice-payments/:paymentId/send",
    params: madeId("paymentId", "ownerPayment"),
    body: { channels: ["sms"], toPhone: "0615550102" },
    status: 200,
    audit: [],
    writes: { sms_message: "+1", outbound_message: "+1" },
    strangers: { ...foreignSays("Owner invoice payment not found"), [OTHER_BUILDING]: [404, "Owner invoice payment not found"] },
    saved({ changes, app }) {
      expect(changes.sms_message.added[0]).toMatchObject({ company_id: C, to_phone: "252615550102", status: "SENT", user_id: OWNER.id });
      expect(app.sent).toHaveLength(1);
      expect(app.sent[0].message).toContain("45");
      expect(changes.outbound_message.added[0]).toMatchObject({ company_id: C, channel: "SMS", to: "252615550102", body: app.sent[0].message, status: "SENT", error: null, provider_message_id: changes.sms_message.added[0].provider_message_id });
    },
    refuses: [
      { why: "no channel", body: { channels: [] }, status: 400, error: '{"channels":["Too small: expected array to have >=1 items"]}' },
      { why: "one that does not exist", params: { paymentId: NOBODY }, status: 404, error: "Owner invoice payment not found" },
    ],
  },
  {
    route: "POST /pos/ledger/:tenantId/payments",
    params: { tenantId: TENANT.owned },
    body: { amount: 12.5, paidIntoAccountId: CASH.bank, paymentMethodId: METHOD.bank, paidAt: "2026-12-09" },
    status: 201,
    money: true,
    audit: [],
    writes: { pos_tenant_payment: "+1", tenant: "~1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: { ...foreignSays("Tenant not found"), [OTHER_BUILDING]: [403, "Tenant is not in your assigned buildings"] },
    async saved({ changes, actor, app }) {
      expect(changes.pos_tenant_payment.added[0]).toMatchObject({ company_id: C, tenant_id: TENANT.owned, amount: 12.5, balance_after: 22.5, recorded_by_id: actor!.id, paid_into_account_id: CASH.bank });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "CREDIT", amount: 12.5 });
      const { before, after } = changes.tenant.changed[0];
      expect({ ...after, updated_at: 0 }).toEqual({ ...before, updated_at: 0 });
      expect(await booked(app, changes)).toEqual({ SHOP_ACCOUNT_PAYMENT: ["Cash & Bank 12.5", "SHOP_RECEIVABLE -12.5"] });
    },
    refuses: [
      { why: "an amount of nothing", body: { amount: 0 }, status: 400, error: "Payment amount must be greater than zero" },
      { why: "more than is owed", body: { amount: 35.01, paidIntoAccountId: CASH.bank, paymentMethodId: METHOD.bank }, status: 400, error: "Payment cannot be more than the $35.00 owed on the Shop Account" },
      { why: "no account", body: { amount: 5 }, status: 400, error: 'Choose the Cash & Bank Account it was "Paid into"' },
      { why: "another Company's account", body: { amount: 5, paidIntoAccountId: CASH.foreign, paymentMethodId: METHOD.bank }, status: 400, error: "Cash & Bank Account not found or inactive" },
      { why: "another Company's tenant", params: { tenantId: TENANT.foreign }, status: 404, error: "Tenant not found" },
    ],
  },
  {
    route: "POST /supplier-accounts/bills/:billId/payments",
    mounts: ["admin"],
    params: madeId("billId", "bill"),
    body: { amount: 50.2, ...FROM_BANK },
    status: 201,
    money: true,
    audit: [],
    writes: { supplier_bill: "~1", supplier_payment: "+1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays("Supplier Bill not found"),
    async saved({ changes, app }) {
      expect(changes.supplier_bill.changed[0].after).toMatchObject({ id: made.bill, paid_amount: 50.2, balance: 70.2, status: "PART_PAID" });
      expect(changes.supplier_payment.added[0]).toMatchObject({ company_id: C, supplier_id: SUPPLIER, amount: 50.2, account_id: CASH.bank, recorded_by_id: ADMIN.id });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 50.2 });
      expect(await booked(app, changes)).toEqual({ SUPPLIER_PAYMENT: ["Cash & Bank -50.2", "OWED_TO_UTILITY_PROVIDERS 50.2"] });
    },
    refuses: [
      { why: "an amount of nothing", body: { ...FROM_BANK, amount: 0 }, status: 400, error: "Enter an amount more than zero" },
      { why: "a negative amount", body: { ...FROM_BANK, amount: -1 }, status: 400, error: "Enter an amount more than zero" },
      { why: "more than is owed", body: { ...FROM_BANK, amount: 120.41 }, status: 400, error: "The amount is more than the balance of $120.40" },
      { why: "another Company's account", body: { ...FROM_BANK, accountId: CASH.foreign, amount: 5 }, status: 404, error: "Cash & Bank Account not found or inactive" },
      { why: "an account without the money", body: { ...FROM_BANK, accountId: CASH.empty, amount: 5 }, status: 400, error: "Insufficient balance in Petty cash" },
      { why: "a paid bill", params: madeId("billId", "billPaid"), status: 400, error: "This bill is already paid" },
    ],
  },
  {
    route: "POST /supplier-accounts/payments/:paymentId/cancel",
    mounts: ["admin"],
    params: madeId("paymentId", "billPayment"),
    body: REASON,
    status: 200,
    money: true,
    audit: [],
    writes: { supplier_bill: "~1", supplier_payment: "~1", account: "~1", account_transaction: "+1", journal_entry: "+1 ~1", journal_line: "+2" },
    async saved({ changes, app }) {
      expect(changes.supplier_payment.changed[0].after).toMatchObject({ id: made.billPayment, is_cancelled: true, cancel_reason: REASON.reason });
      expect(changes.supplier_bill.changed[0].after).toMatchObject({ id: made.billPaid, paid_amount: 0, balance: 30, status: "UNPAID" });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "CREDIT", amount: 30 });
      expect(await booked(app, changes)).toEqual({ SUPPLIER_PAYMENT: ["Cash & Bank 30", "OWED_TO_UTILITY_PROVIDERS -30"] });
    },
    refuses: [{ why: "no reason", body: {}, status: 400, error: "A reason is required to cancel" }],
  },
  {
    route: "POST /bulk-utility-bills/:billId/payments",
    mounts: ["admin"],
    params: madeId("billId", "bulk"),
    body: { amount: 100.3, ...FROM_BANK },
    status: 201,
    money: true,
    audit: [],
    writes: { bulk_utility_bill: "~1", bulk_utility_bill_payment: "+1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: foreignSays("Bulk Bill not found"),
    async saved({ changes, app }) {
      expect(changes.bulk_utility_bill.changed[0].after).toMatchObject({ id: made.bulk, paid_amount: 100.3, balance: 110.3, status: "PART_PAID" });
      expect(changes.bulk_utility_bill_payment.added[0]).toMatchObject({ company_id: C, amount: 100.3, account_id: CASH.bank, recorded_by_id: ADMIN.id });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "DEBIT", amount: 100.3 });
      expect(await booked(app, changes)).toEqual({ BULK_UTILITY_BILL_PAYMENT: ["Cash & Bank -100.3", "OWED_TO_UTILITY_PROVIDERS 100.3"] });
    },
    refuses: [
      { why: "an amount of nothing", body: { ...FROM_BANK, amount: 0 }, status: 400, error: "Enter an amount more than zero" },
      { why: "more than is owed", body: { ...FROM_BANK, amount: 210.61 }, status: 400, error: "The amount is more than the balance of $210.60" },
      { why: "another Company's account", body: { ...FROM_BANK, accountId: CASH.foreign, amount: 5 }, status: 400, error: "Cash & Bank Account not found or inactive" },
      { why: "an account without the money", body: { ...FROM_BANK, accountId: CASH.empty, amount: 5 }, status: 400, error: "Insufficient balance in Petty cash" },
      { why: "a paid bill", params: madeId("billId", "bulkPaid"), status: 400, error: "This bill is already paid" },
    ],
  },
  {
    route: "POST /bulk-utility-bills/payments/:paymentId/cancel",
    mounts: ["admin"],
    params: madeId("paymentId", "bulkPayment"),
    body: REASON,
    status: 200,
    money: true,
    audit: [],
    writes: { bulk_utility_bill: "~1", bulk_utility_bill_payment: "~1", account: "~1", account_transaction: "+1", journal_entry: "+1 ~1", journal_line: "+2" },
    async saved({ changes, app }) {
      expect(changes.bulk_utility_bill_payment.changed[0].after).toMatchObject({ id: made.bulkPayment, is_cancelled: true, cancel_reason: REASON.reason });
      expect(changes.bulk_utility_bill.changed[0].after).toMatchObject({ id: made.bulkPaid, paid_amount: 0, balance: 75, status: "UNPAID" });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: "CREDIT", amount: 75 });
      expect(await booked(app, changes)).toEqual({ BULK_UTILITY_BILL_PAYMENT: ["Cash & Bank 75", "OWED_TO_UTILITY_PROVIDERS -75"] });
    },
    refuses: [{ why: "no reason", body: {}, status: 400, error: "A reason is required to cancel" }],
  },
  {
    route: "PUT /settings/waafipay",
    mounts: ["admin"],
    body: { merchantUid: "M-NEW", apiUserId: "user-new", apiKey: "the-new-api-key", webhookSigningSecret: "the-new-signing-secret", defaultCurrency: "USD" },
    status: 200,
    audit: [],
    writes: { company_waafipay_settings: "~1" },
    strangers: { [FOREIGN_ADMIN]: null },
    async saved({ changes, answer, app }) {
      const { after } = changes.company_waafipay_settings.changed[0];
      expect(app.waafi.asked).toMatchObject([{ service: "API_GETSERVICES", params: { merchantUid: "M-NEW", apiUserId: "user-new", apiKey: "the-new-api-key" } }]);
      expect(after).toMatchObject({ company_id: C, merchant_uid: "M-NEW", api_user_id: "user-new", api_url: app.waafi.url, webhook_secret: CALLBACK.token, updated_by_user_id: ADMIN.id });
      const { decryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
      expect([after.api_key_encrypted, after.webhook_signing_secret_encrypted].map((v) => decryptSmsSecret(String(v)))).toEqual(["the-new-api-key", "the-new-signing-secret"]);
      expect(answer.text + JSON.stringify(changes)).not.toMatch(/the-new-/);
    },
    refuses: [
      { why: "a currency that is not one", body: { defaultCurrency: "dollars" }, status: 400, error: '{"defaultCurrency":["Currency must be a 3-letter code"]}' },
      { why: "a key WaafiPay refuses", waafi: "declined", asks: true, status: 400, error: "Configuration error — contact admin" },
    ],
  },
  {
    route: "POST /settings/waafipay/test",
    mounts: ["admin"],
    body: {},
    status: 200,
    audit: [],
    writes: {},
    strangers: { [FOREIGN_ADMIN]: null },
    saved({ answer, app }) {
      expect(app.waafi.asked).toMatchObject([{ service: "API_GETSERVICES", params: { merchantUid: "M-C", apiKey: API_KEY } }]);
      expect(answer.text).not.toContain(API_KEY);
    },
    refuses: [
      { why: "an environment that does not exist", body: { environment: "LIVE" }, status: 400, error: '{"environment":["Invalid option: expected one of \\"SANDBOX\\"|\\"PRODUCTION\\""]}' },
      { why: "a key WaafiPay refuses", waafi: "declined", asks: true, status: 400, error: "Configuration error — contact admin" },
    ],
  },
  // ------------------------------------------------------------------ platform staff
  {
    route: "POST /companies/:id/one-time-payment",
    mounts: ["global"],
    params: { id: C },
    body: { amount: 75.25, notes: "Set-up help" },
    status: 201,
    audit: [],
    writes: { platform_payment: "+1" },
    saved: ({ changes }) => expect(changes.platform_payment.added[0]).toMatchObject({ company_id: C, type: "ONE_TIME", method: "MANUAL", amount: 75.25, discount_amount: 0, status: "PAID", notes: "Set-up help" }),
    refuses: [
      { why: "an amount of nothing", body: { amount: 0 }, status: 400, error: '{"amount":["Too small: expected number to be >0"]}' },
      { why: "a negative amount", body: { amount: -1 }, status: 400, error: '{"amount":["Too small: expected number to be >0"]}' },
      { why: "a Company that does not exist", params: { id: NOBODY }, status: 404, error: "Company not found" },
    ],
  },
  {
    // Asked for and not yet paid, at a promo code's discount: the amount is kept as typed, the discount beside it.
    route: "POST /companies/:id/one-time-payment",
    mounts: ["global"],
    params: { id: C },
    body: { amount: 80.5, promoCodeId: PROMO, markPaid: false },
    status: 201,
    audit: [],
    writes: { platform_payment: "+1", promo_code_usage: "+1" },
    saved({ changes }) {
      const [payment] = changes.platform_payment.added;
      expect(payment).toMatchObject({ company_id: C, type: "ONE_TIME", method: "MANUAL", amount: 80.5, discount_amount: 8.05, promo_code_id: PROMO, status: "PENDING", completed_at: null, membership_id: null });
      expect(changes.promo_code_usage.added[0]).toMatchObject({ promo_code_id: PROMO, company_id: C, payment_id: payment.id, discount_applied: 8.05 });
    },
    refuses: [{ why: "a promo code nobody has", body: { amount: 80.5, promoCodeId: NOBODY }, status: 400, error: "Promo code not found or inactive" }],
  },
  {
    route: "POST /companies/:id/subscription-payment",
    mounts: ["global"],
    params: { id: C },
    body: {},
    status: 201,
    audit: [],
    writes: { platform_payment: "+1" },
    // The price the Company agreed to (49.50, one building) and 10 for its second building; not the 80 the plan costs today.
    saved: ({ changes }) => expect(changes.platform_payment.added[0]).toMatchObject({ company_id: C, type: "SUBSCRIPTION", method: "MANUAL", amount: 59.5, status: "PENDING" }),
    refuses: [
      { why: "a promo code", body: { promoCodeId: NOBODY }, status: 400, error: /^Promo codes are switched off/ },
      { why: "a Company with no plan", params: { id: D }, status: 400, error: "Company has no assigned plan" },
    ],
  },
  {
    route: "POST /companies/:id/payments/:paymentId/mark-paid",
    mounts: ["global"],
    params: { id: C, paymentId: PLATFORM_PAYMENT.asked },
    body: {},
    status: 200,
    audit: [],
    writes: { platform_payment: "~1", company_membership: "+1", company: "~1" },
    saved({ changes }) {
      const [membership] = changes.company_membership.added;
      expect(changes.platform_payment.changed[0].after).toMatchObject({ id: PLATFORM_PAYMENT.asked, status: "PAID", amount: 49.5, membership_id: membership.id });
      expect(membership).toMatchObject({ company_id: C, plan_id: PLAN, plan_version_id: VERSION, start_date: "2026-12-20T00:00:00", end_date: "2027-01-20T00:00:00" });
      expect(changes.company.changed[0].after).toMatchObject({ id: C, current_membership_id: membership.id });
    },
    // Round 1: a payment that does not exist is not found, before anything is written (it was a 400 from Prisma's update).
    refuses: [
      { why: "a payment that does not exist", params: { paymentId: NOBODY }, status: 404, error: "Payment not found" },
      { why: "another Company's payment", params: { id: D, paymentId: PLATFORM_PAYMENT.asked }, status: 404, error: "Payment not found" },
    ],
  },
  {
    route: "POST /companies/:id/pay-subscription-waafi",
    mounts: ["global"],
    params: { id: C },
    body: PHONE,
    waafi: "waiting",
    // Round 2: one platform attempt in flight per Company. The Company's seeded attempt (REF.platform) still waits, so a
    // second request is answered 409 and WaafiPay is not asked (it was a 200 and a second attempt). The request that goes
    // out is proved in waafi-once-cases.ts.
    status: 409,
    audit: [],
    writes: {},
    saved({ app, answer }) {
      expect(app.waafi.asked).toEqual([]);
      expect(answer.body).toMatchObject({ code: "PAYMENT_IN_PROGRESS", data: { referenceId: REF.platform, paymentId: PLATFORM_PAYMENT.waafi } });
      expect(answer.text).not.toContain(API_KEY);
    },
    refuses: [
      { why: "no phone", body: {}, status: 400, error: '{"phone":["Invalid input: expected string, received undefined"]}' },
      { why: "a promo code", body: { ...PHONE, promoCodeId: NOBODY }, status: 400, error: /^Promo codes are switched off/ },
      { why: "a Company with no plan", params: { id: D }, status: 400, error: "Company has no assigned plan" },
    ],
  },
  {
    // Round 3: a platform administrator settles as not taken a platform attempt whose answer is not known.
    route: "POST /companies/:id/waafi-settle/:referenceId",
    mounts: ["global"],
    params: { id: D, referenceId: REF.platformChecking },
    body: { reason: "Nothing in WaafiPay's portal" },
    status: 200,
    audit: { action: "PLATFORM_WAAFIPAY_SETTLED", entity_type: "PlatformWaafiPayTransaction", entity_id: REF.platformChecking, user_id: PLATFORM.id, company_id: D },
    writes: { platform_waafipay_transactions: "~1", platform_payment: "~1" },
    saved({ changes, answer }) {
      expect(answer.body?.data).toEqual({ referenceId: REF.platformChecking, status: "FAILED" });
      expect(changes.platform_waafipay_transactions.changed[0].after).toMatchObject({ reference_id: REF.platformChecking, status: "FAILED", outcome_unknown_at: null });
      expect(changes.platform_payment.changed[0].after).toMatchObject({ id: PLATFORM_PAYMENT.checking, status: "FAILED" });
    },
    refuses: [
      { why: "no reason", body: {}, status: 400, error: /at least 3 characters/ },
      { why: "an attempt WaafiPay may still answer", params: { id: C, referenceId: REF.platform }, status: 409, error: /not being checked with WaafiPay/ },
      { why: "another Company's reference", params: { id: C, referenceId: REF.platformChecking }, status: 404, error: "Payment transaction not found" },
    ],
  },
  {
    route: "PUT /settings/integrations/waafipay",
    mounts: ["global"],
    body: { merchantUid: "M-NEW", apiUserId: "user-new", apiKey: "the-new-api-key" },
    status: 200,
    audit: [],
    writes: { platform_integration_settings: "~1" },
    async saved({ changes, answer, app }) {
      const { after } = changes.platform_integration_settings.changed[0];
      expect(app.waafi.asked).toMatchObject([{ service: "API_GETSERVICES", params: { merchantUid: "M-NEW", apiUserId: "user-new", apiKey: "the-new-api-key" } }]);
      expect(after).toMatchObject({ merchant_uid: "M-NEW", api_user_id: "user-new", waafi_enabled: true, webhook_secret: CALLBACK.platform });
      const { decryptSmsSecret } = await import("@/utils/sms-credentials-crypto");
      expect(decryptSmsSecret(String(after.api_key_encrypted))).toBe("the-new-api-key");
      expect(answer.text + JSON.stringify(changes)).not.toMatch(/the-new-/);
    },
    refuses: [],
  },
  {
    route: "POST /settings/integrations/waafipay/test",
    mounts: ["global"],
    body: {},
    status: 200,
    audit: [],
    writes: {},
    saved({ answer, app }) {
      expect(app.waafi.asked).toMatchObject([{ service: "API_GETSERVICES", params: { merchantUid: "M-P", apiKey: API_KEY } }]);
      expect(answer.text).not.toContain(API_KEY);
    },
    refuses: [{ why: "a key WaafiPay refuses", waafi: "declined", asks: true, status: 400, error: "Configuration error — contact admin" }],
  },
  // ------------------------------------------------------------------ the providers' callbacks, with no login
  {
    route: "POST /waafipay/callback",
    mounts: ["webhooks"],
    body: report(REF.waiting, "APPROVED", 390),
    headers: signed("event-1"),
    status: 200,
    money: true,
    audit: [],
    writes: { waafipay_webhook_events: "+1", waafipay_transactions: "~1", financial_payment: "+1", invoice: "~1", rent_schedule: "~1", account: "~1", account_transaction: "+1", document_number_counter: "~1", owner_ledger_transaction: "+2", journal_entry: "+1", journal_line: "+5" },
    async saved({ changes, answer, app }) {
      expect(answer.text).toBe("OK");
      const [payment] = changes.financial_payment.added;
      expect(payment).toMatchObject({ company_id: C, invoice_id: INVOICE.waiting, tenant_id: TENANT.owned, amount: 390, allocated_rent: 390, gateway_reference: REF.waiting, account_id: CASH.mobile });
      expect(changes.waafipay_transactions.changed[0].after).toMatchObject({ reference_id: REF.waiting, status: "COMPLETED", financial_payment_id: payment.id });
      expect(changes.invoice.changed[0].after).toMatchObject({ id: INVOICE.waiting, paid_amount: 390, balance: 0, status: "PAID" });
      expect(ownerRows(changes)).toEqual([["RENT_INCOME", 390], ["SERVICE_FEE", 39]]);
      expect(await booked(app, changes)).toEqual({ PAYMENT: ["Cash & Bank 390", "OWNER_FUNDS_PAYABLE -351", "RENT_RECEIVABLE -390", "SERVICE_FEE_INCOME -39", "UNCOLLECTED_OWNER_RENT 390"] });
    },
    refuses: [
      { why: "no signature", headers: undefined, status: 400, error: "invalid webhook" },
      { why: "a signature made with another secret", headers: signed("event-1", "not the secret"), status: 400, error: "invalid webhook" },
      { why: "a signature ten minutes old", headers: signed("event-1", CALLBACK.signing, new Date(NOW.getTime() - 600_000)), status: 400, error: "invalid webhook" },
      { why: "a merchant nobody is", body: { ...report(REF.waiting, "APPROVED", 390), merchant_uid: "M-NONE" }, status: 403, error: "forbidden" },
      { why: "the older form with no token", body: { responseCode: "2001", params: { state: "APPROVED", referenceId: REF.waiting } }, status: 403, error: "forbidden" },
      // Round 1: the older, unsigned form is refused whatever it holds, the Company's token too.
      { why: "the older form with no reference", query: `token=${CALLBACK.token}`, body: { responseCode: "2001" }, status: 403, error: "forbidden" },
    ],
  },
  {
    route: "POST /waafipay/platform",
    mounts: ["webhooks"],
    query: `token=${CALLBACK.platform}`,
    // Round 1: paid only for the amount and currency asked; an approval that names neither is not paid.
    body: { responseCode: "2001", responseMsg: "RCS_SUCCESS", params: { state: "APPROVED", referenceId: REF.platform, txAmount: "49.50", currency: "USD" } },
    status: 200,
    audit: { action: "SUBSCRIPTION_PAYMENT_COMPLETED", entity_type: "PlatformPayment", entity_id: PLATFORM_PAYMENT.waafi, company_id: C },
    writes: { platform_waafipay_transactions: "~1", platform_payment: "~1", company_membership: "+1", company: "~1" },
    saved({ changes }) {
      const [membership] = changes.company_membership.added;
      expect(changes.platform_payment.changed[0].after).toMatchObject({ id: PLATFORM_PAYMENT.waafi, status: "PAID", membership_id: membership.id, reference_id: REF.platform });
      expect(changes.platform_waafipay_transactions.changed[0].after).toMatchObject({ reference_id: REF.platform, status: "COMPLETED" });
      expect(membership).toMatchObject({ company_id: C, plan_version_id: VERSION, start_date: "2026-12-20T00:00:00", end_date: "2027-01-20T00:00:00" });
    },
    refuses: [
      { why: "no token", query: undefined, status: 401, error: "Invalid webhook token" },
      { why: "a Company's token", query: `token=${CALLBACK.token}`, status: 401, error: "Invalid webhook token" },
      { why: "no reference", body: { responseCode: "2001" }, status: 400, error: "Missing referenceId" },
      { why: "a reference that does not exist", body: { responseCode: "2001", params: { state: "APPROVED", referenceId: "plat_none" } }, status: 404, error: "Transaction not found" },
    ],
  },
  {
    route: "POST /hormuud/dlr",
    mounts: ["webhooks"],
    query: `token=${CALLBACK.dlr}`,
    body: { MessageID: "sms-1", DLRStatus: "Delivered", DLRTime: "2026-12-09T08:00:00.000Z" },
    status: 200,
    audit: [],
    writes: { sms_message: "~1" },
    saved: ({ changes }) => expect(changes.sms_message.changed[0].after).toMatchObject({ provider_message_id: "sms-1", status: "DELIVERED", delivered_at: "2026-12-09T08:00:00" }),
    refuses: [
      { why: "no token", query: undefined, status: 400, error: "missing token" },
      { why: "a token nobody has", query: "token=none", status: 403, error: "forbidden" },
      { why: "no message", body: { DLRStatus: "Delivered" }, status: 400, error: "missing MessageID" },
      { why: "a message that does not exist", body: { MessageID: "sms-none", DLRStatus: "Delivered" }, status: 404, error: "unknown message" },
    ],
  },
];

// ------------------------------------------------------------------ more than one request

/** Sends and expects the status. */
const ok = async (answer: Promise<Answer>, status = 200) => {
  const a = await answer;
  expect(a.status, a.text).toBe(status);
  return a;
};
const addedIn = async (app: SaveRouteApp, before: Snapshot, table: string) => changesOf(before, await app.rows())[table]?.added ?? [];

/** Takes a payment, undoes it, and finds every figure of money where it was. */
const undone = (title: string, table: string, take: (app: SaveRouteApp) => Promise<Answer>, undo: (app: SaveRouteApp, id: string) => Promise<Answer>) => ({
  title: `${title}: every figure of money is back where it was`,
  async run(app: SaveRouteApp) {
    const before = await app.rows();
    await take(app);
    const [payment, ...more] = await addedIn(app, before, table);
    expect(more).toEqual([]);
    expect(figures(await app.rows())).not.toEqual(figures(before));
    await undo(app, String(payment.id));
    expect(figures(await app.rows())).toEqual(figures(before));
  },
});

/**
 * The same request twice: one row in `table`. `second` is what the later one is told. Where `atOnce` is given the two are
 * also sent together, and `writes` is the table both wait to write.
 */
const twice = (title: string, table: string, writes: string, first: number, second: [status: number, says: string], send: (app: SaveRouteApp) => Promise<Answer>, atOnce?: [status: number, says: string]) =>
  (["one after the other", ...(atOnce ? (["both at once"] as const) : [])] as const).map((how) => ({
    title: `the same request twice, ${how}: ${title}`,
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      let answers: Answer[];
      if (how === "both at once") {
        const race = await app.atOnce(writes, [() => send(app), () => send(app)]);
        expect(race.waited, "requests under way at once").toBe(2);
        answers = race.answers.sort((a, b) => a.status - b.status);
      } else answers = [await send(app), await send(app)];
      const [status, says] = how === "both at once" ? atOnce! : second;
      expect([answers[0].status, answers[1].status, said(answers[1])]).toEqual([first, status, says]);
      expect(await addedIn(app, before, table)).toHaveLength(1);
    },
  }));

// ------------------------------------------------------------------ the utility share already paid to its Supplier

/**
 * The owner, 21 December 2026: a tenant payment whose utility share has gone out to its Supplier in a payout is not
 * refunded, reversed or cancelled. Its share is paid into the EVC wallet and the payouts come out of the bank, so the two
 * share no Cash & Bank Account row.
 */
const POWER = { invoiceId: INVOICE.power, tenantId: TENANT.company, allocatedRent: 0, allocatedDeposit: 0, allocatedWater: 0, paymentMethodId: METHOD.bank, accountId: CASH.mobile, paymentMonth: "2026-12", paidAt: "2026-12-10" };
/** Pays `amount` of the power Invoice by hand; the new payment's id. */
const payPower = async (app: SaveRouteApp, amount: number) => {
  const before = await app.rows();
  await ok(app.request(ADMIN, "POST", "/admin/financial/payments", { ...POWER, amount, allocatedElectricity: amount }), 201);
  const [payment, ...more] = await addedIn(app, before, "financial_payment");
  expect(more).toEqual([]);
  return String(payment.id);
};
const payout = (app: SaveRouteApp, amount: number) => app.request(ADMIN, "POST", `/admin/supplier-accounts/${SUPPLIER}/payouts`, { amount, ...FROM_BANK, paidAt: "2026-12-11" });
const cancelIt = (app: SaveRouteApp, id: string) => app.request(ADMIN, "POST", `/admin/financial/payments/${id}/cancel`, REASON);
/** What the Supplier's utility share has made payable to it, read as the payout reads it. */
const payable = async () => (await (await import("@/services/supplier/supplier-bill.service")).supplierLedgerBalances((await db()) as never, C, SUPPLIER)).utilityPayable;
/** Pays the whole power Invoice by WaafiPay; the new payment's row. */
const payPowerByWaafi = async (app: SaveRouteApp) => {
  const before = await app.rows();
  await ok(app.request(CALI, "POST", `/tenant/invoices/${INVOICE.power}/pay-waafi`, PHONE));
  const [payment, ...more] = await addedIn(app, before, "financial_payment");
  expect([more, payment.amount]).toEqual([[], 210.6]);
  return payment;
};
/** A Supplier Bill of the year before the books start, and the Opening Balances confirmed with it in them, without the Supplier's id. */
const preStartBill = async (app: SaveRouteApp, total: number) => {
  const id = hexId(0x9305);
  await app.insert("supplier_bill", { id, company_id: C, supplier_id: SUPPLIER, category_id: CATEGORY, bill_number: "SB-0900", description: "Transformer", bill_date: day("2025-12-15"), total_amount: total, paid_amount: 0, balance: total, status: "UNPAID", updated_at: NOW });
  const before = await app.rows();
  await (await import("@/services/books/opening-balances.service")).confirmOpeningBalances(await db(), C, {}, { createdById: ADMIN.id });
  const opening = (await addedIn(app, before, "journal_line")).filter((l) => l.credit === total);
  expect(opening.map((l) => l.supplier_id)).toEqual([null]);
  return id;
};
const payBill = (app: SaveRouteApp, id: string, amount: number) => app.request(ADMIN, "POST", `/admin/supplier-accounts/bills/${id}/payments`, { amount, ...FROM_BANK });
/** The three ways a payment is undone, each after collecting 210.60. */
const UNDO = {
  cancelled: async (app: SaveRouteApp) => { const id = await payPower(app, 210.6); return () => cancelIt(app, id); },
  "deleted by the manager": async (app: SaveRouteApp) => { const id = await payPower(app, 210.6); return () => app.request(MANAGER, "DELETE", `/manager/financial/payments/${id}`, REASON); },
  "refunded by WaafiPay": async (app: SaveRouteApp) => { const { id } = await payPowerByWaafi(app); return () => app.request(ADMIN, "POST", `/admin/financial/payments/${id}/refund-waafi`, {}); },
};
/** Collects 210.60 and undoes it: the reversal is exact, and every figure is back. */
const collectedAndUndone = async (app: SaveRouteApp, take: (app: SaveRouteApp) => Promise<() => ReturnType<typeof cancelIt>>) => {
  const start = figures(await app.rows());
  const undo = await take(app);
  const before = await app.rows();
  await ok(undo());
  const changes = changesOf(before, await app.rows());
  expect(await booked(app, changes)).toEqual({ PAYMENT: ["Cash & Bank -210.6", "OWED_TO_UTILITY_PROVIDERS 210.6", "RENT_RECEIVABLE 210.6", "UNCOLLECTED_SUPPLIER_UTILITY -210.6"] });
  expect(changes.account_transaction.added.map((t) => [t.account_id, t.type, t.amount])).toEqual([[CASH.mobile, "DEBIT", 210.6]]);
  expect(figures(await app.rows())).toEqual(start);
};
const sharePaid = (collected: string, unpaid: string) =>
  `The utility share of this payment has already been paid to the supplier Juba Repairs: ${collected} was collected for it, and ${unpaid} is still unpaid. The payment cannot be refunded, reversed or cancelled.`;

/**
 * One tenant with a lease in each Building: rent 111 in HODAN (11 paid), 222 in BAKARA (22 paid), an open Invoice for each.
 * BAKARA's Invoice names no Building of its own: its Unit's Building places it. Made by the cases that need it, so no
 * recorded answer meets it.
 */
const BOTH = hexId(0x2a01);
async function leaseInBothBuildings(app: SaveRouteApp) {
  const at = { updated_at: day("2026-11-20") };
  const { syncInvoiceBooks } = await import("@/services/financial/rent-postings.service");
  await app.insert("core_persons", { id: hexId(0x3a01), company_id: C, kind: "INDIVIDUAL", origin: "RECORDED", name: "Both", ...at });
  await app.insert("tenant", { id: BOTH, company_id: C, person_id: hexId(0x3a01), display_name: "Both", is_active: true, ...at });
  for (const [n, building, rent] of [[1, HODAN, 111], [2, BAKARA, 222]] as const) {
    const id = hexId(0x1a00 + n);
    await app.insert("unit", { id, company_id: C, building_id: building, unit_number: `both-${n}`, floor_number: 1, status: "OCCUPIED", ...at });
    await app.insert("pm_rental_profiles", { id, unit_id: id, company_id: C, status: "OCCUPIED", ...at });
    await app.insert("lease", { id, company_id: C, unit_id: id, status: "ACTIVE", start_date: day("2026-01-01"), end_date: day("2026-12-31"), rent_amount: rent, billing_period_months: 1, currency: "USD", ...at });
    await app.insert("lease_tenant", { id, company_id: C, lease_id: id, tenant_id: BOTH, role: "PRIMARY", ...at });
    await app.insert("rent_schedule", { id, company_id: C, lease_id: id, period_start_date: day("2026-12-01"), period_end_date: day("2026-12-31"), due_date: day("2026-12-05"), expected_amount: rent, paid_amount: 0, status: "OVERDUE", ...at });
    await app.insert("invoice", { id, company_id: C, invoice_number: `BOTH-${n}`, lease_id: id, unit_id: id, tenant_id: BOTH, building_id: building === BAKARA ? null : building, rent_amount: rent, total_amount: rent, balance: rent, status: "OVERDUE", invoice_date: day("2026-12-01"), due_date: day("2026-12-05"), period_start_date: day("2026-12-01"), period_end_date: day("2026-12-31"), ...at });
    await (await db()).$transaction((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: id }));
    await ok(app.request(ADMIN, "POST", "/admin/financial/payments", { invoiceId: id, tenantId: BOTH, amount: 11 * n, paymentMethodId: METHOD.bank, accountId: CASH.bank, paymentMonth: "2026-12", paidAt: "2026-12-10" }), 201);
  }
}
/** The two managers, each of one of those Buildings, and the admin. */
const READERS = [[MANAGER, "manager"], [OTHER_MANAGER, "manager"], [ADMIN, "admin"]] as const;

const also = [
  {
    title: "an Invoice marked not payable online: its tenant is refused as staff are, for all of it or a part, before WaafiPay is asked and with every table as it was; marked payable, it is paid",
    async run(app: SaveRouteApp) {
      const mark = (on: boolean) => app.raw.$executeRawUnsafe(`UPDATE invoice SET allow_waafi_pay = ${on} WHERE id = '${INVOICE.due}'`);
      await mark(false);
      const before = await app.rows();
      const REFUSED = { success: false, error: "Online payment is not enabled for this invoice", code: "WAAFI_DISABLED" };
      const askedBy = [
        [AMINA, `/tenant/invoices/${INVOICE.due}`, PHONE],
        [AMINA, `/tenant/invoices/${INVOICE.due}`, { ...PHONE, amount: 20.5 }],
        // Refused before an attempt already on the Invoice is looked at.
        [CALI, `/tenant/invoices/${INVOICE.offline}`, PHONE],
        [ADMIN, `/admin/financial/invoices/${INVOICE.due}`, PHONE],
      ] as const;
      for (const [who, invoice, body] of askedBy) {
        const answer = await ok(app.request(who, "POST", `${invoice}/pay-waafi`, body), 400);
        expect(answer.body, `${who.name} ${invoice}`).toEqual(REFUSED);
      }
      // Another tenant is told the same of it, marked or not: that it is not there.
      const toAnother = async () => (await ok(app.request(CALI, "POST", `/tenant/invoices/${INVOICE.due}/pay-waafi`, PHONE), 404)).body;
      const marked = await toAnother();
      expect(marked).toMatchObject({ success: false, error: "Invoice not found" });
      await mark(true);
      expect(await toAnother()).toEqual(marked);
      await mark(false);
      expect(app.waafi.asked).toEqual([]);
      expect(changesOf(before, await app.rows())).toEqual({});
      // The portal reads the mark in the answers it already gets.
      const listed = (await ok(app.request(AMINA, "GET", "/tenant/invoices"))).body!.data.find((i: { id: string }) => i.id === INVOICE.due);
      expect(listed.allowWaafiPay).toBe(false);
      expect((await ok(app.request(AMINA, "GET", `/tenant/invoices/${INVOICE.due}`))).body!.data.allowWaafiPay).toBe(false);

      await mark(true);
      expect((await ok(app.request(AMINA, "POST", `/tenant/invoices/${INVOICE.due}/pay-waafi`, PHONE))).body!.data.status).toBe("COMPLETED");
      expect(app.waafi.asked).toHaveLength(1);
    },
  },
  {
    title: "a tenant who leases in two Buildings, the payment form: a manager is given his own Building's lease, Invoices and total, an admin both",
    async run(app: SaveRouteApp) {
      await leaseInBothBuildings(app);
      const seen: unknown[] = [];
      for (const [actor, mount] of READERS) {
        const answer = await ok(app.request(actor, "GET", `/${mount}/financial/tenants/${BOTH}/payment-context`));
        const data = answer.body!.data as { openInvoices: { invoiceNumber: string }[]; apartments: { unitNumber: string }[]; outstandingBalance: number };
        seen.push([data.openInvoices.map((i) => i.invoiceNumber).sort(), data.apartments.map((a) => a.unitNumber).sort(), data.outstandingBalance]);
      }
      expect(seen).toEqual([
        [["BOTH-1"], ["both-1"], 100],
        [["BOTH-2"], ["both-2"], 200],
        [["BOTH-1", "BOTH-2"], ["both-1", "both-2"], 300],
      ]);
    },
  },
  {
    title: "a tenant who leases in two Buildings, the list of tenants: a manager is given his own Building's lease, an admin both",
    async run(app: SaveRouteApp) {
      await leaseInBothBuildings(app);
      const seen: unknown[] = [];
      for (const [actor, mount] of READERS) {
        const answer = await ok(app.request(actor, "GET", `/${mount}/tenants?search=Both`));
        const tenants = answer.body!.data as { id: string; leaseTenants: { lease: { unit: { unitNumber: string; building: { id: string } } } }[] }[];
        seen.push(tenants.map((t) => [t.id, t.leaseTenants.map(({ lease }) => [lease.unit.unitNumber, lease.unit.building.id]).sort()]));
      }
      expect(seen).toEqual([
        [[BOTH, [["both-1", HODAN]]]],
        [[BOTH, [["both-2", BAKARA]]]],
        [[BOTH, [["both-1", HODAN], ["both-2", BAKARA]]]],
      ]);
    },
  },
  {
    title: "a tenant whose lease ended in one Building and runs in another, the filters of the list of tenants: a manager's look at his own Building only, an admin's at both",
    async run(app: SaveRouteApp) {
      await leaseInBothBuildings(app);
      const [inHodan, inBakara] = [hexId(0x1a01), hexId(0x1a02)];
      await app.raw.$executeRawUnsafe(`UPDATE lease SET status = 'EXPIRED' WHERE id = '${inHodan}'`);
      const seen: Record<string, string> = {};
      for (const [actor, mount, whose] of [[MANAGER, "manager", "HODAN"], [OTHER_MANAGER, "manager", "BAKARA"], [ADMIN, "admin", "all"]] as const) {
        const listed: string[] = [];
        for (const [name, query] of [["active", "leaseStatus=active"], ["ended", "leaseStatus=ended"], ["no lease", "leaseStatus=no_lease"], ["Unit in HODAN", `unitId=${inHodan}`], ["Unit in BAKARA", `unitId=${inBakara}`]]) {
          const tenants = (await ok(app.request(actor, "GET", `/${mount}/tenants?search=Both&${query}`))).body!.data as { id: string }[];
          if (tenants.some((t) => t.id === BOTH)) listed.push(name);
        }
        seen[whose] = listed.join(", ");
      }
      expect(seen).toEqual({ HODAN: "ended, Unit in HODAN", BAKARA: "active, Unit in BAKARA", all: "active, Unit in HODAN, Unit in BAKARA" });
    },
  },
  {
    title: "a tenant who leases in two Buildings, the tenant's page: a manager is given his own Building's leases, payments and totals, an admin both",
    async run(app: SaveRouteApp) {
      await leaseInBothBuildings(app);
      const seen: unknown[] = [];
      for (const [actor, mount] of READERS) {
        const answer = await ok(app.request(actor, "GET", `/${mount}/tenants/${BOTH}`));
        const { leases, recentPayments, financialSummary: sum } = answer.body!.data as { leases: { unit: { unitNumber: string } }[]; recentPayments: { amount: number }[]; financialSummary: Record<string, number> };
        seen.push({
          units: leases.map((l) => l.unit.unitNumber).sort(),
          payments: recentPayments.map((p) => p.amount).sort(),
          leases: [sum.leaseCount, sum.activeLeaseCount, sum.rentAmount],
          schedule: [sum.totalInvoiced, sum.amountApplied, sum.totalOutstanding],
          paid: sum.totalPaid,
          invoices: [sum.invoiceTotal, sum.invoicePaid, sum.invoiceBalance],
        });
      }
      expect(seen).toEqual([
        { units: ["both-1"], payments: [11], leases: [1, 1, 111], schedule: [111, 11, 100], paid: 11, invoices: [111, 11, 100] },
        { units: ["both-2"], payments: [22], leases: [1, 1, 222], schedule: [222, 22, 200], paid: 22, invoices: [222, 22, 200] },
        { units: ["both-1", "both-2"], payments: [11, 22], leases: [2, 2, 333], schedule: [333, 33, 300], paid: 33, invoices: [333, 33, 300] },
      ]);
    },
  },
  {
    title: "a tenant who leases in two Buildings, the tenant's documents: a manager is given the tenant's own and those of his own Building, an admin all",
    async run(app: SaveRouteApp) {
      await leaseInBothBuildings(app);
      const [inHodan, inBakara] = [hexId(0x1a01), hexId(0x1a02)];
      const photo = (name: string) => `https://files.example.test/${name}.png`;
      const tied: [string, Record<string, string>][] = [
        ["own", {}],
        ["HODAN lease", { lease_id: inHodan }], ["HODAN unit", { unit_id: inHodan }], ["HODAN building", { building_id: HODAN }],
        ["BAKARA lease", { lease_id: inBakara }], ["BAKARA unit", { unit_id: inBakara }], ["BAKARA building", { building_id: BAKARA }],
        ["HODAN building, BAKARA lease", { building_id: HODAN, lease_id: inBakara }],
      ];
      // The newest is BAKARA's photograph, then HODAN's: the picture a list shows is the newest one the reader is given.
      const photos: [string, Record<string, string>][] = [["HODAN photo", { lease_id: inHodan }], ["BAKARA photo", { lease_id: inBakara }]];
      for (const [i, [name, to]] of [...tied, ...photos].entries()) {
        const type = name.endsWith("photo") ? "PASSPORT_PHOTO" : "OTHER";
        await app.insert("document", { id: hexId(0x6a00 + i), company_id: C, tenant_id: BOTH, name, file_name: `${i}.png`, type, url: photo(name.replace(/\W+/g, "-")), file_size: 1, file_type: "image/png", uploaded_by_id: ADMIN.id, uploaded_at: day(`2026-11-${10 + i}`), updated_at: NOW, ...to });
      }
      const seen: unknown[] = [];
      for (const [actor, mount] of READERS) {
        const names = (documents: unknown) => (documents as { name: string }[]).map((d) => d.name).sort();
        const page = (await ok(app.request(actor, "GET", `/${mount}/tenants/${BOTH}`))).body!.data as { documents: unknown; photoUrl: string };
        const list = (await ok(app.request(actor, "GET", `/${mount}/tenants/${BOTH}/documents`))).body!.data;
        const [listed] = (await ok(app.request(actor, "GET", `/${mount}/tenants?search=Both`))).body!.data as { photoUrl: string }[];
        expect(names(page.documents), "the page and the list of documents").toEqual(names(list));
        seen.push([names(list), page.photoUrl, listed.photoUrl]);
      }
      const every = [...tied, ...photos].map(([name]) => name);
      const of = (building: string) => every.filter((n) => n === "own" || (n.startsWith(building) && !n.includes(","))).sort();
      expect(seen).toEqual([
        [of("HODAN"), photo("HODAN-photo"), photo("HODAN-photo")],
        [of("BAKARA"), photo("BAKARA-photo"), photo("BAKARA-photo")],
        [[...every].sort(), photo("BAKARA-photo"), photo("BAKARA-photo")],
      ]);
    },
  },
  {
    title: "a tenant who leases in two Buildings, the stored picture: a manager is not given one that is the file of the other Building's document, an admin is",
    async run(app: SaveRouteApp) {
      await leaseInBothBuildings(app);
      const file = "https://files.example.test/Both-Picture.png";
      const store = (url: string) => app.raw.$executeRawUnsafe(`UPDATE tenant SET photo_url = '${url}' WHERE id = '${BOTH}'`);
      const id = hexId(0x6b01);
      await app.insert("document", { id, company_id: C, tenant_id: BOTH, lease_id: hexId(0x1a02), name: "Picture", file_name: "p.png", type: "PASSPORT_PHOTO", url: file, file_size: 1, file_type: "image/png", uploaded_by_id: ADMIN.id, updated_at: NOW });
      const seen: Record<string, unknown> = {};
      for (const [which, url, change] of [
        ["the file of BAKARA's document", file, null],
        ["the same file, written with a query", `${file}?v=2`, null],
        ["the file of BAKARA's document that names no tenant", file, `UPDATE document SET tenant_id = NULL WHERE id = '${id}'`],
        ["a file of no document", "https://files.example.test/own.png", null],
      ] as const) {
        await store(url);
        if (change) await app.raw.$executeRawUnsafe(change);
        for (const [actor, mount, whose] of [[MANAGER, "manager", "HODAN"], [OTHER_MANAGER, "manager", "BAKARA"], [ADMIN, "admin", "all"]] as const) {
          const one = `/${mount}/tenants/${BOTH}`;
          const given = async (method: string, to: string, body?: object) => (await ok(app.request(actor, method, to, body))).body!.data;
          const page = (await given("GET", one)) as { photoUrl: string | null };
          const [listed] = (await given("GET", `/${mount}/tenants?search=Both`)) as { photoUrl: string | null }[];
          const saved = (await given("PUT", one, { occupation: "Trader" })) as { photoUrl: string | null };
          // The page and the list give the document's own address first; the answer to a save gives the stored one.
          seen[`${which}: ${whose}`] = [page.photoUrl, listed.photoUrl, saved.photoUrl];
        }
      }
      const NONE = [null, null, null];
      const [asStored, own] = [`${file}?v=2`, "https://files.example.test/own.png"];
      expect(seen).toEqual({
        "the file of BAKARA's document: HODAN": NONE,
        "the file of BAKARA's document: BAKARA": [file, file, file],
        "the file of BAKARA's document: all": [file, file, file],
        "the same file, written with a query: HODAN": NONE,
        "the same file, written with a query: BAKARA": [file, file, asStored],
        "the same file, written with a query: all": [file, file, asStored],
        "the file of BAKARA's document that names no tenant: HODAN": NONE,
        "the file of BAKARA's document that names no tenant: BAKARA": [file, file, file],
        "the file of BAKARA's document that names no tenant: all": [file, file, file],
        "a file of no document: HODAN": [own, own, own],
        "a file of no document: BAKARA": [own, own, own],
        "a file of no document: all": [own, own, own],
      });

      // The same file is also a document he is given: then he is given the picture, on every answer alike.
      await store(file);
      await app.insert("document", { id: hexId(0x6b02), company_id: C, tenant_id: BOTH, lease_id: hexId(0x1a01), name: "Copy", file_name: "p.png", type: "OTHER", url: file, file_size: 1, file_type: "image/png", uploaded_by_id: ADMIN.id, updated_at: NOW });
      const both = [
        await ok(app.request(MANAGER, "GET", `/manager/tenants/${BOTH}`)),
        await ok(app.request(MANAGER, "PUT", `/manager/tenants/${BOTH}`, { occupation: "Trader" })),
      ].map((a) => (a.body!.data as { photoUrl: string | null }).photoUrl);
      const [inList] = (await ok(app.request(MANAGER, "GET", "/manager/tenants?search=Both"))).body!.data as { photoUrl: string | null }[];
      expect([...both, inList.photoUrl]).toEqual([file, file, file]);

      // The answer to a new portal login holds the tenant too: with that document, without it, and to the admin.
      const login = async (actor: typeof ADMIN, mount: string, email: string) => {
        const made = await ok(app.request(actor, "POST", `/${mount}/tenants/${BOTH}/create-user`, { name: "Both", email, password: "Stand-in-1234!" }), 201);
        await app.raw.$executeRawUnsafe(`UPDATE tenant SET user_id = NULL WHERE id = '${BOTH}'`);
        return (made.body!.data as { tenant: { photoUrl: string | null } }).tenant.photoUrl;
      };
      expect(await login(MANAGER, "manager", "both@example.test")).toBe(file);
      await app.raw.$executeRawUnsafe(`DELETE FROM document WHERE id = '${hexId(0x6b02)}'`);
      expect(await login(MANAGER, "manager", "both-2@example.test")).toBeNull();
      expect(await login(ADMIN, "admin", "both-3@example.test")).toBe(file);
    },
  },
  {
    title: "one file that is another Building's document and another tenant's own: a manager is not given it as the first tenant's picture, on the list as on his page",
    async run(app: SaveRouteApp) {
      await leaseInBothBuildings(app);
      const file = `https://files.example.test/tenants/${BOTH}/Shared-Picture.png`;
      await app.raw.$executeRawUnsafe(`UPDATE tenant SET photo_url = '${file}' WHERE id = '${BOTH}'`);
      const document = (id: string, extra: object) => app.insert("document", { id, company_id: C, name: "Paper", file_name: "p.png", type: "OTHER", url: file, file_size: 1, file_type: "image/png", uploaded_by_id: ADMIN.id, updated_at: NOW, ...extra });
      await document(hexId(0x6b11), { tenant_id: BOTH, lease_id: hexId(0x1a02) }); // BAKARA's, of BOTH
      await document(hexId(0x6b12), { tenant_id: TENANT.owned }); // the other tenant's own, tied to nothing
      const seen: Record<string, unknown> = {};
      for (const [actor, mount, whose] of [[MANAGER, "manager", "HODAN"], [ADMIN, "admin", "all"]] as const) {
        const listed = (await ok(app.request(actor, "GET", `/${mount}/tenants?limit=100`))).body!.data as { id: string; photoUrl: string | null }[];
        const page = (await ok(app.request(actor, "GET", `/${mount}/tenants/${BOTH}`))).body!.data as { photoUrl: string | null };
        seen[whose] = { otherIsListed: listed.some((t) => t.id === TENANT.owned), list: listed.find((t) => t.id === BOTH)!.photoUrl, page: page.photoUrl };
      }
      expect(seen).toEqual({ HODAN: { otherIsListed: true, list: null, page: null }, all: { otherIsListed: true, list: file, page: file } });
    },
  },
  {
    title: "documents on the Building, Unit and lease pages: a manager is given those whose every tie is in his Buildings, an admin all",
    async run(app: SaveRouteApp) {
      await leaseInBothBuildings(app);
      const [one, two] = [hexId(0x1a01), hexId(0x1a02)]; // the Unit and the lease of HODAN, and of BAKARA
      const ties: [string, Record<string, string>][] = [
        ["HODAN", { building_id: HODAN, unit_id: one, lease_id: one }],
        ["HODAN, BAKARA's Unit", { building_id: HODAN, unit_id: two, lease_id: one }],
        ["HODAN, BAKARA's lease", { building_id: HODAN, unit_id: one, lease_id: two }],
        ["BAKARA, HODAN's Unit and lease", { building_id: BAKARA, unit_id: one, lease_id: one }],
      ];
      for (const [i, [name, tie]] of ties.entries()) {
        await app.insert("document", { id: hexId(0x6d00 + i), company_id: C, tenant_id: BOTH, name, file_name: `${i}.pdf`, type: "OTHER", url: `https://files.example.test/${i}.pdf`, file_size: 1, file_type: "application/pdf", uploaded_by_id: ADMIN.id, uploaded_at: day(`2026-12-0${i + 1}`), updated_at: NOW, ...tie });
      }
      // The lease page gives the 20 newest: BAKARA's papers must not take the places of the manager's own.
      for (let i = 0; i < 20; i++) {
        await app.insert("document", { id: hexId(0x6e00 + i), company_id: C, name: "newer", file_name: "n.pdf", type: "OTHER", url: `https://files.example.test/n${i}.pdf`, file_size: 1, file_type: "application/pdf", uploaded_by_id: ADMIN.id, uploaded_at: day("2026-12-09"), updated_at: NOW, unit_id: two, lease_id: one });
      }
      const names = async (actor: typeof ADMIN, to: string, of: (data: never) => { name: string }[]) => [...new Set(of((await ok(app.request(actor, "GET", to))).body!.data as never).map((d) => d.name))].sort();
      const page = (data: { documents: { name: string }[] }) => data.documents;
      const seen: Record<string, unknown> = {};
      for (const [actor, mount, whose] of [[MANAGER, "manager", "HODAN"], [ADMIN, "admin", "all"]] as const) {
        seen[whose] = {
          building: await names(actor, `/${mount}/buildings/${HODAN}`, page),
          unit: await names(actor, `/${mount}/units/${one}`, page),
          lease: await names(actor, `/${mount}/leases/${one}`, page),
          list: await names(actor, `/${mount}/leases/${one}/documents`, (data: { name: string }[]) => data),
        };
      }
      expect(seen).toEqual({
        HODAN: { building: ["HODAN"], unit: ["HODAN"], lease: ["HODAN"], list: ["HODAN"] },
        all: {
          building: ["HODAN", "HODAN, BAKARA's Unit", "HODAN, BAKARA's lease"],
          unit: ["BAKARA, HODAN's Unit and lease", "HODAN", "HODAN, BAKARA's lease"],
          lease: ["newer"],
          list: ["BAKARA, HODAN's Unit and lease", "HODAN", "HODAN, BAKARA's Unit", "newer"],
        },
      });
      // The admin's answer, key by key and in its order: the newest first.
      const adminUnit = (await ok(app.request(ADMIN, "GET", `/admin/units/${one}`))).body!.data as { documents: object[] };
      expect(adminUnit.documents.map((d) => Object.values(d)[1])).toEqual(["BAKARA, HODAN's Unit and lease", "HODAN, BAKARA's lease", "HODAN"]);
      expect(adminUnit.documents.map((d) => Object.keys(d))).toEqual(Array(3).fill(["id", "name", "fileName", "type", "url", "fileSize", "fileType", "uploadedAt"]));
      // The other manager, of BAKARA, on his own pages.
      const his = [
        await names(OTHER_MANAGER, `/manager/buildings/${BAKARA}`, page),
        await names(OTHER_MANAGER, `/manager/units/${two}`, page),
        await names(OTHER_MANAGER, `/manager/leases/${two}`, page),
        await names(OTHER_MANAGER, `/manager/leases/${two}/documents`, (data: { name: string }[]) => data),
      ];
      expect(his).toEqual([[], [], [], []]);
    },
  },
  {
    title: "a tenant who leases in two Buildings, deleted: refused while either lease runs, and a manager is told of a lease in his own Building only",
    async run(app: SaveRouteApp) {
      await leaseInBothBuildings(app);
      const HIS = [400, "Cannot delete tenant with an active lease"];
      const seen: Record<string, unknown> = {};
      for (const running of ["both", "BAKARA only"]) {
        if (running !== "both") await app.raw.$executeRawUnsafe(`UPDATE lease SET status = 'EXPIRED' WHERE id = '${hexId(0x1a01)}'`);
        const before = await app.rows();
        for (const [actor, mount, whose] of [[MANAGER, "manager", "HODAN"], [OTHER_MANAGER, "manager", "BAKARA"], [ADMIN, "admin", "all"]] as const) {
          const answer = await app.request(actor, "DELETE", `/${mount}/tenants/${BOTH}`);
          seen[`${running}: ${whose}`] = [answer.status, said(answer)];
        }
        expect(changesOf(before, await app.rows()), running).toEqual({});
      }
      expect(seen).toEqual({
        "both: HODAN": HIS, "both: BAKARA": HIS, "both: all": HIS,
        "BAKARA only: HODAN": [403, "You cannot delete this tenant"], "BAKARA only: BAKARA": HIS, "BAKARA only: all": HIS,
      });
    },
  },
  {
    title: "the WaafiPay status of a payment, asked by someone it is not for: 404, and no table changes",
    async run(app: SaveRouteApp) {
      // Reading a status settles the attempt: an approval WaafiPay has given and nobody has read yet is recorded as a
      // payment, and a refusal closes the attempt. So the reader must be known to be its own before anything is read.
      const attempt = { company_id: C, tenant_id: TENANT.owned, status: "PENDING", phone: "252615550101", currency: "USD", updated_at: NOW };
      const UNREAD = { approved: "INV-UNREAD-APPROVED-1", refused: "INV-UNREAD-REFUSED-1" };
      await app.insert("waafipay_transactions", { ...attempt, id: hexId(0x72f1), reference_id: UNREAD.approved, invoice_id: INVOICE.due, amount: 400, response_code: "2001", raw_response: { responseCode: "2001", params: { state: "APPROVED", transactionId: "waafi-tx-unread" } } });
      await app.insert("waafipay_transactions", { ...attempt, id: hexId(0x72f2), reference_id: UNREAD.refused, invoice_id: INVOICE.cash, amount: 410, response_code: "5310", raw_response: { responseCode: "5310", responseMsg: "Rejected by the payer" } });
      const before = await app.rows();
      for (const [invoice, reference] of [[INVOICE.due, UNREAD.approved], [INVOICE.cash, UNREAD.refused]] as const) {
        const admin = (of: string) => `/admin/financial/invoices/${of}/waafi-status/${reference}`;
        const tenant = `/tenant/invoices/${invoice}/waafi-status/${reference}`;
        for (const [why, who, to] of [
          ["another Company's admin", D_ADMIN, admin(invoice)],
          ["the Company's admin, under another Invoice", ADMIN, admin(INVOICE.company)],
          ["another Company's tenant", D_TENANT, tenant],
          ["another tenant of the Company", CALI, tenant],
        ] as const) {
          const answer = await ok(app.request(who, "GET", to), 404);
          expect(said(answer), `${why}, ${reference}`).toBe("Payment not found");
          expect(changesOf(before, await app.rows()), `${why}, ${reference}`).toEqual({});
        }
      }
      // Its own readers are answered, and the read settles it as before: the tenant who pays, and the Company's admin.
      expect((await ok(app.request(AMINA, "GET", `/tenant/invoices/${INVOICE.cash}/waafi-status/${UNREAD.refused}`))).body!.data).toMatchObject({ referenceId: UNREAD.refused, status: "CANCELLED" });
      expect((await ok(app.request(ADMIN, "GET", `/admin/financial/invoices/${INVOICE.due}/waafi-status/${UNREAD.approved}`))).body!.data).toMatchObject({ referenceId: UNREAD.approved, status: "COMPLETED" });
    },
  },
  undone("a tenant payment, then cancelled", "financial_payment", (app) => ok(app.request(ADMIN, "POST", "/admin/financial/payments", TENANT_PAYMENT), 201), (app, id) => ok(app.request(ADMIN, "POST", `/admin/financial/payments/${id}/cancel`, REASON))),
  undone("a tenant payment, then deleted", "financial_payment", (app) => ok(app.request(MANAGER, "POST", "/manager/financial/payments", { ...TENANT_PAYMENT, unitId: UNIT.owned }), 201), (app, id) => ok(app.request(MANAGER, "DELETE", `/manager/financial/payments/${id}`, REASON))),
  undone("a WaafiPay payment, then refunded", "financial_payment", (app) => ok(app.request(AMINA, "POST", `/tenant/invoices/${INVOICE.due}/pay-waafi`, PHONE)), (app, id) => ok(app.request(ADMIN, "POST", `/admin/financial/payments/${id}/refund-waafi`, {}))),
  undone("an Owner Invoice paid from the Owner's balance, then cancelled", "owner_invoice_payment", (app) => ok(app.request(ADMIN, "POST", `/admin/financial/owner-invoices/${made.ownerInvoice}/payments`, { amount: 60, source: "OWNER_BALANCE" }), 201), (app, id) => ok(app.request(ADMIN, "POST", `/admin/financial/owner-invoice-payments/${id}/cancel`, REASON))),
  undone("an Owner Invoice paid into the bank, then cancelled", "owner_invoice_payment", (app) => ok(app.request(ADMIN, "POST", `/admin/financial/owner-invoices/${made.ownerInvoice}/payments`, { amount: 25.5, source: "ACCOUNT", ...FROM_BANK }), 201), (app, id) => ok(app.request(ADMIN, "POST", `/admin/financial/owner-invoice-payments/${id}/cancel`, REASON))),
  undone("a Supplier Bill paid, then cancelled", "supplier_payment", (app) => ok(app.request(ADMIN, "POST", `/admin/supplier-accounts/bills/${made.bill}/payments`, { amount: 120.4, ...FROM_BANK }), 201), (app, id) => ok(app.request(ADMIN, "POST", `/admin/supplier-accounts/payments/${id}/cancel`, REASON))),
  undone("a Bulk Bill paid, then cancelled", "bulk_utility_bill_payment", (app) => ok(app.request(ADMIN, "POST", `/admin/bulk-utility-bills/${made.bulk}/payments`, { amount: 210.6, ...FROM_BANK }), 201), (app, id) => ok(app.request(ADMIN, "POST", `/admin/bulk-utility-bills/payments/${id}/cancel`, REASON))),

  {
    title: "a utility share collected and paid out to its Supplier: cancelling or deleting the payment is refused, and nothing changes",
    async run(app: SaveRouteApp) {
      expect(await payable()).toBe(0);
      const id = await payPower(app, 210.6);
      expect(await payable()).toBe(210.6);
      await ok(payout(app, 210.6), 201);
      expect(await payable()).toBe(0);
      const before = await app.rows();
      for (const [why, answer] of [
        ["cancelled", cancelIt(app, id)],
        ["deleted by the Building's manager", app.request(MANAGER, "DELETE", `/manager/financial/payments/${id}`, REASON)],
      ] as const) {
        const a = await ok(answer, 400);
        expect(said(a), why).toBe(sharePaid("$210.60", "none of it"));
        expect(changesOf(before, await app.rows()), why).toEqual({});
      }
      expect(await payable()).toBe(0);
    },
  },
  {
    title: "a utility share paid by WaafiPay and paid out to its Supplier: the refund is refused before WaafiPay is asked, and nothing changes",
    async run(app: SaveRouteApp) {
      const start = await app.rows();
      await ok(app.request(CALI, "POST", `/tenant/invoices/${INVOICE.power}/pay-waafi`, PHONE));
      const [payment, ...more] = await addedIn(app, start, "financial_payment");
      expect(more).toEqual([]);
      expect(payment).toMatchObject({ invoice_id: INVOICE.power, amount: 210.6, allocated_electricity: 210.6 });
      await ok(payout(app, 210.6), 201);
      const [before, asked] = [await app.rows(), app.waafi.asked.length];
      const a = await ok(app.request(ADMIN, "POST", `/admin/financial/payments/${payment.id}/refund-waafi`, {}), 400);
      expect([said(a), a.body?.code]).toEqual([sharePaid("$210.60", "none of it"), "UTILITY_SHARE_PAID_OUT"]);
      expect(app.waafi.asked).toHaveLength(asked);
      expect(changesOf(before, await app.rows())).toEqual({});
      expect(await payable()).toBe(0);
    },
  },
  {
    title: "a utility share partly paid out: the payment whose share still fits is cancelled, to the cent; the one that does not is refused",
    async run(app: SaveRouteApp) {
      const first = await payPower(app, 100);
      const second = await payPower(app, 110.6);
      await ok(payout(app, 50), 201);
      expect(await payable()).toBe(160.6);
      const before = await app.rows();
      await ok(cancelIt(app, second));
      const changes = changesOf(before, await app.rows());
      expect(changes.financial_payment.changed.map((c) => [c.after.id, c.after.is_deleted])).toEqual([[second, true]]);
      expect(changes.account_transaction.added.map((t) => [t.account_id, t.type, t.amount])).toEqual([[CASH.mobile, "DEBIT", 110.6]]);
      expect(await booked(app, changes)).toEqual({ PAYMENT: ["Cash & Bank -110.6", "OWED_TO_UTILITY_PROVIDERS 110.6", "RENT_RECEIVABLE 110.6", "UNCOLLECTED_SUPPLIER_UTILITY -110.6"] });
      expect(await payable()).toBe(50);
      const left = await app.rows();
      expect(said(await ok(cancelIt(app, first), 400))).toBe(sharePaid("$100.00", "only $50.00"));
      expect(changesOf(left, await app.rows())).toEqual({});
      expect(await payable()).toBe(50);
    },
  },
  ...Object.entries(UNDO).flatMap(([way, take]) => [
    {
      title: `the Supplier has a bill from before the books start, and nothing is paid out: the payment is ${way}`,
      async run(app: SaveRouteApp) {
        await preStartBill(app, 300);
        await collectedAndUndone(app, take);
      },
    },
    {
      title: `the Supplier's bill from before the books start is paid: the payment is ${way}`,
      async run(app: SaveRouteApp) {
        await ok(payBill(app, await preStartBill(app, 300), 300), 201);
        await collectedAndUndone(app, take);
      },
    },
  ]),
  {
    title: "the Supplier has a bill from before the books start, and part of the share is paid out: refused, and the message says what is still unpaid",
    async run(app: SaveRouteApp) {
      await ok(payBill(app, await preStartBill(app, 100), 100), 201);
      const id = await payPower(app, 210.6);
      await ok(payout(app, 110.6), 201);
      const before = await app.rows();
      expect(said(await ok(cancelIt(app, id), 400))).toBe(sharePaid("$210.60", "only $100.00"));
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    title: "the share is all paid out, and the Supplier has a paid bill from before the books start: refused, and nothing changes",
    async run(app: SaveRouteApp) {
      const id = await payPower(app, 210.6);
      await ok(payout(app, 210.6), 201);
      // After the payout, which counts the bill against the share.
      await ok(payBill(app, await preStartBill(app, 100), 100), 201);
      const before = await app.rows();
      expect(said(await ok(cancelIt(app, id), 400))).toBe(sharePaid("$210.60", "none of it"));
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    title: "WaafiPay has returned a payment whose share is paid out: staff are told to cancel the payout and press Refund, which records it and asks WaafiPay nothing",
    async run(app: SaveRouteApp) {
      const start = figures(await app.rows());
      const payment = await payPowerByWaafi(app);
      const beforePayout = await app.rows();
      await ok(payout(app, 210.6), 201);
      const [paidOut] = await addedIn(app, beforePayout, "supplier_payment");
      const [before, asked] = [await app.rows(), app.waafi.asked.length];
      await ok(app.request(null, "POST", "/webhooks/waafipay/callback", report(String(payment.gateway_reference), "APPROVED", 210.6, "refund"), signed("event-1")), 500);
      const told = changesOf(before, await app.rows());
      const action = "Cancel the payout to the supplier first, then press Refund again: nothing more is sent to WaafiPay, it is only recorded.";
      expect(told.financial_payment).toBeUndefined();
      expect.soft(told.posting_failure.added).toMatchObject([{ error_name: "REFUND_NOT_RECORDED", error_message: expect.stringContaining(action) }]);

      const refund = () => app.request(ADMIN, "POST", `/admin/financial/payments/${payment.id}/refund-waafi`, {});
      const refused = await app.rows();
      expect.soft(said(await ok(refund(), 400))).toContain(action);
      expect(changesOf(refused, await app.rows())).toEqual({});

      await ok(app.request(ADMIN, "POST", `/admin/supplier-accounts/payments/${paidOut.id}/cancel`, REASON));
      await ok(refund());
      expect(app.waafi.asked).toHaveLength(asked);
      const [row] = changesOf(before, await app.rows()).financial_payment.changed;
      expect([row.after.id, row.after.status]).toEqual([payment.id, "REFUNDED"]);
      expect(figures(await app.rows())).toEqual(start);
    },
  },
  {
    title: "a payout and a cancel at once that cannot both fit: one is done, the other refused, and nothing is owed back",
    async run(app: SaveRouteApp) {
      const id = await payPower(app, 210.6);
      const before = await app.rows();
      const race = await app.atOnce("journal_entry", [() => payout(app, 210.6), () => cancelIt(app, id)]);
      expect(race.waited, "requests under way at once").toBe(2);
      const [paid, cancelled] = race.answers;
      const changes = changesOf(before, await app.rows());
      // Soft, so that both being done shows below as the rows they wrote.
      expect.soft([paid.status, cancelled.status].sort()).toSatisfy((s: number[]) => (s[0] === 200 && s[1] === 400) || (s[0] === 201 && s[1] === 400));
      if (paid.status === 201) {
        expect(said(cancelled)).toBe(sharePaid("$210.60", "none of it"));
        expect(changes.supplier_payment.added.map((p) => p.amount)).toEqual([210.6]);
        expect(changes.financial_payment).toBeUndefined();
      } else {
        expect([cancelled.status, said(paid)]).toEqual([200, "Nothing is payable to this Supplier"]);
        expect(changes.supplier_payment).toBeUndefined();
        expect(changes.financial_payment.changed.map((c) => [c.after.id, c.after.is_deleted])).toEqual([[id, true]]);
      }
      expect(await payable()).toBe(0);
    },
  },
  {
    title: "a payout and a cancel at once that both fit: both are done, and nothing is owed back",
    async run(app: SaveRouteApp) {
      await payPower(app, 100);
      const second = await payPower(app, 110.6);
      const before = await app.rows();
      const race = await app.atOnce("journal_entry", [() => payout(app, 100), () => cancelIt(app, second)]);
      expect(race.waited, "requests under way at once").toBe(2);
      expect(race.answers.map((a) => [a.status, a.status < 300 ? "" : said(a)])).toEqual([[201, ""], [200, ""]]);
      const changes = changesOf(before, await app.rows());
      expect(changes.supplier_payment.added.map((p) => p.amount)).toEqual([100]);
      expect(changes.financial_payment.changed.map((c) => [c.after.id, c.after.is_deleted])).toEqual([[second, true]]);
      expect(await payable()).toBe(0);
    },
  },

  ...twice("a tenant payment", "financial_payment", "account", 201, [400, "Cannot record payment on cancelled or fully paid invoice"], (app) => app.request(ADMIN, "POST", "/admin/financial/payments", FULL_PAYMENT), [400, "This would pay 501.00 of rent on T-7002, which billed only 250.50. Put the amount on the charges still owed (e.g. rent) instead."]),
  ...twice("an Owner Invoice payment", "owner_invoice_payment", "account", 201, [400, "Cannot record a payment on a cancelled or fully paid owner invoice"], (app) => app.request(ADMIN, "POST", `/admin/financial/owner-invoices/${made.ownerInvoice}/payments`, { amount: 60, source: "ACCOUNT", ...FROM_BANK }), [400, "Amount is more than the $0.00 still owed"]),
  ...twice("a Supplier payment", "supplier_payment", "account", 201, [400, "This bill is already paid"], (app) => app.request(ADMIN, "POST", `/admin/supplier-accounts/bills/${made.bill}/payments`, { amount: 120.4, ...FROM_BANK }), [400, "This bill is already paid"]),
  ...twice("a Bulk Bill payment", "bulk_utility_bill_payment", "account", 201, [400, "This bill is already paid"], (app) => app.request(ADMIN, "POST", `/admin/bulk-utility-bills/${made.bulk}/payments`, { amount: 210.6, ...FROM_BANK }), [400, "This bill is already paid"]),
  ...twice("a Shop Account payment", "pos_tenant_payment", "tenant", 201, [400, "Payment cannot be more than the $0.00 owed on the Shop Account"], (app) => app.request(ADMIN, "POST", `/admin/pos/ledger/${TENANT.owned}/payments`, { amount: 35, paidIntoAccountId: CASH.bank, paymentMethodId: METHOD.bank }), [400, "Payment cannot be more than the $0.00 owed on the Shop Account"]),
  ...twice("a WaafiPay payment", "financial_payment", "waafipay_transactions", 200, [400, "This invoice cannot accept payments"], (app) => app.request(AMINA, "POST", `/tenant/invoices/${INVOICE.due}/pay-waafi`, PHONE)),
  ...twice("WaafiPay's callback", "financial_payment", "waafipay_transactions", 200, [200, "OK"], (app) => app.request(null, "POST", "/webhooks/waafipay/callback", report(REF.waiting, "APPROVED", 390), signed("event-1")), [200, "OK"]),
  ...twice("a refund", "account_transaction", "account", 200, [400, "This payment has already been refunded"], (app) => app.request(ADMIN, "POST", `/admin/financial/payments/${PAYMENT.waafi}/refund-waafi`, {})),

  {
    title: "payments in bulk: the refusal names the row and its rule",
    async run(app: SaveRouteApp) {
      for (const [why, body, rule] of BULK_REFUSED) {
        const answer = await ok(app.request(ADMIN, "POST", "/admin/financial/payments/bulk", { payments: [TENANT_PAYMENT, body] }), 400);
        expect(answer.body?.data.failures, why).toEqual([{ index: 1, invoiceId: body.invoiceId, error: rule }]);
      }
    },
  },
  {
    title: "WaafiPay's callback under a new event id, after the payment is recorded: no second payment",
    async run(app: SaveRouteApp) {
      const tell = (event: string) => ok(app.request(null, "POST", "/webhooks/waafipay/callback", report(REF.waiting, "APPROVED", 390), signed(event)));
      const before = await app.rows();
      await tell("event-1");
      const once = figures(await app.rows());
      await tell("event-2");
      expect(figures(await app.rows())).toEqual(once);
      expect(await addedIn(app, before, "financial_payment")).toHaveLength(1);
    },
  },
  {
    // Round 1: the older form carries no signature, so it pays nothing, however often it is told; the signed message pays.
    title: "WaafiPay's callback in its older form: refused, and told again still nothing",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      for (let i = 0; i < 2; i++) {
        expect((await ok(app.request(null, "POST", `/webhooks/waafipay/callback?token=${CALLBACK.token}`, { responseCode: "2001", responseMsg: "RCS_SUCCESS", params: { state: "APPROVED", referenceId: REF.waiting, txAmount: "390.00" } }), 403)).text).toContain("forbidden");
        expect(changesOf(before, await app.rows())).toEqual({});
      }
    },
  },
  {
    title: "Hormuud's delivery report, told again, changes nothing",
    async run(app: SaveRouteApp) {
      const tell = () => ok(app.request(null, "POST", `/webhooks/hormuud/dlr?token=${CALLBACK.dlr}`, { MessageID: "sms-1", DLRStatus: "Delivered", DLRTime: "2026-12-09T08:00:00.000Z" }));
      await tell();
      const once = await app.rows();
      await tell();
      expect(changesOf(once, await app.rows())).toEqual({});
    },
  },
  {
    title: "WaafiPay is slow to answer: nothing is recorded until it does, and then one payment",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      let answer = () => {};
      app.waafi.holds = new Promise((r) => (answer = r));
      let over = false;
      const paying = app.request(AMINA, "POST", `/tenant/invoices/${INVOICE.due}/pay-waafi`, PHONE).finally(() => (over = true));
      try {
        await vi.waitFor(() => expect(app.waafi.asked).toHaveLength(1), { timeout: 5_000 });
        await new Promise((r) => setTimeout(r, 500));
        expect(over).toBe(false);
        const changes = changesOf(before, await app.rows());
        expect(Object.keys(changes)).toEqual(["waafipay_transactions"]);
        expect(changes.waafipay_transactions.added).toMatchObject([{ status: "PENDING", amount: 740, financial_payment_id: null }]);
      } finally {
        answer();
      }
      await ok(paying);
      expect(await addedIn(app, before, "financial_payment")).toMatchObject([{ amount: 740, invoice_id: INVOICE.due }]);
    },
  },
  {
    title: "WaafiPay's callback for a reference nobody has, and for another amount: no payment",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      for (const [i, body] of [report("INV-NONE", "APPROVED", 390), report(REF.waiting, "APPROVED", 39)].entries()) {
        expect((await ok(app.request(null, "POST", "/webhooks/waafipay/callback", body, signed(`event-${i}`)))).text).toBe("OK");
        expect(figures(await app.rows())).toEqual(figures(before));
        expect(await addedIn(app, before, "financial_payment")).toEqual([]);
      }
      // The wrong amount ends the attempt and is kept for staff to see.
      const changes = changesOf(before, await app.rows());
      expect(changes.waafipay_transactions.changed[0].after).toMatchObject({ reference_id: REF.waiting, status: "AMOUNT_REFUSED" });
      expect(changes.posting_failure.added).toHaveLength(1);
    },
  },
  {
    title: "WaafiPay's callback for a payment the payer declined: no payment, and the attempt is closed",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      await ok(app.request(null, "POST", "/webhooks/waafipay/callback", report(REF.waiting, "DECLINED", 390), signed("event-1")));
      const changes = changesOf(before, await app.rows());
      expect(Object.keys(changes).sort()).toEqual(["waafipay_transactions", "waafipay_webhook_events"]);
      expect(changes.waafipay_transactions.changed[0].after).toMatchObject({ reference_id: REF.waiting, status: "CANCELLED", financial_payment_id: null });
    },
  },
  {
    title: "WaafiPay's signed refund: the payment is undone, and told again it changes nothing",
    async run(app: SaveRouteApp) {
      const tell = (event: string) => ok(app.request(null, "POST", "/webhooks/waafipay/callback", report(REF.waafi, "APPROVED", 380, "refund"), signed(event)));
      const was = figures(await app.rows());
      await tell("event-1");
      const once = figures(await app.rows());
      expect([was[`invoice ${INVOICE.waafi}`], once[`invoice ${INVOICE.waafi}`]]).toEqual(["paid 38000, balance 0, PAID", "paid 0, balance 38000, OVERDUE"]);
      await tell("event-2");
      expect(figures(await app.rows())).toEqual(once);
    },
  },
  {
    title: "WaafiPay declines: no payment, and the attempt is closed",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      app.waafi.answers = "declined";
      const answer = await ok(app.request(AMINA, "POST", `/tenant/invoices/${INVOICE.due}/pay-waafi`, PHONE));
      expect(answer.body).toMatchObject({ success: false, data: { status: "CANCELLED", responseCode: "5310" } });
      const changes = changesOf(before, await app.rows());
      expect(Object.keys(changes)).toEqual(["waafipay_transactions"]);
      expect(changes.waafipay_transactions.added[0]).toMatchObject({ status: "CANCELLED", amount: 740, financial_payment_id: null });
    },
  },
  {
    // Rounds 1 and 2: an answer that never came is not a failure. The attempt waits, being checked, with the alarm raised,
    // and the payer is told not to pay again (it was a 502 and a FAILED attempt).
    title: "WaafiPay does not answer: no payment, the payer is told it is being checked; its late approval is then recorded, once",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      app.waafi.answers = "cut";
      const answer = await ok(app.request(AMINA, "POST", `/tenant/invoices/${INVOICE.due}/pay-waafi`, PHONE));
      expect(answer.body).toMatchObject({ data: { status: "PENDING", userMessage: "We are checking this payment with WaafiPay. Do not pay again." } });
      const cut = changesOf(before, await app.rows());
      expect(Object.keys(cut).sort()).toEqual(["posting_failure", "waafipay_transactions"]);
      expect(cut.posting_failure.added[0]).toMatchObject({ error_name: "OUTCOME_UNKNOWN" });
      const [tx] = cut.waafipay_transactions.added;
      expect(tx).toMatchObject({ status: "PENDING", amount: 740, financial_payment_id: null });
      for (const event of ["event-1", "event-2"]) {
        await ok(app.request(null, "POST", "/webhooks/waafipay/callback", report(String(tx.reference_id), "APPROVED", 740), signed(event)));
        expect(await addedIn(app, before, "financial_payment")).toMatchObject([{ amount: 740, invoice_id: INVOICE.due, gateway_reference: tx.reference_id }]);
      }
      expect(figures(await app.rows())[`invoice ${INVOICE.due}`]).toBe("paid 74000, balance 0, PAID");
    },
  },
  {
    title: "more than the Invoice owes is never asked of the payer",
    async run(app: SaveRouteApp) {
      await ok(app.request(ADMIN, "POST", `/admin/financial/invoices/${INVOICE.due}/pay-waafi`, { ...PHONE, amount: 5000 }));
      expect(app.waafi.asked).toMatchObject([{ params: { transactionInfo: { amount: 740 } } }]);
    },
  },
  {
    title: "a refund WaafiPay refuses: the payment stays",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      app.waafi.answers = "declined";
      await ok(app.request(ADMIN, "POST", `/admin/financial/payments/${PAYMENT.waafi}/refund-waafi`, {}), 502);
      // Round 1: the one refund is claimed before WaafiPay is asked, and given back when it refuses: the row is as it was.
      const changes = changesOf(before, await app.rows());
      expect(Object.keys(changes)).toEqual(["waafipay_transactions"]);
      expect(changes.waafipay_transactions.changed[0].after).toMatchObject({ reference_id: REF.waafi, status: "COMPLETED", refund_claimed_at: null, financial_payment_id: PAYMENT.waafi });
    },
  },
  // ---------------------------------------------------------------- what the platform bills a Company
  {
    title: "a Company's subscription marked paid twice: one payment, one month of membership; the second answer is the same, and changes nothing",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const mark = () => ok(app.request(PLATFORM, "POST", `/global/companies/${C}/payments/${PLATFORM_PAYMENT.asked}/mark-paid`));
      const first = await mark();
      const once = await app.rows();
      expect(changesOf(before, once).company_membership.added).toHaveLength(1);
      const again = await mark();
      expect(changesOf(once, await app.rows())).toEqual({});
      expect([again.body?.data.payment.status, again.body?.data.membership.id]).toEqual(["PAID", first.body?.data.membership.id]);
    },
  },
  ...(["approved", "declined", "cut"] as const).map((how) => ({
    title: `platform staff ask a Company's phone for its subscription, and WaafiPay ${how === "cut" ? "does not answer" : `has it ${how}`}: ${how === "approved" ? "paid once, with one month of membership" : "not paid, and no membership"}`,
    async run(app: SaveRouteApp) {
      // The attempt still waiting is over, so a new one may go out.
      await ok(app.request(PLATFORM, "POST", `/global/companies/${C}/payments/${PLATFORM_PAYMENT.waafi}/mark-paid`));
      const before = await app.rows();
      app.waafi.answers = how;
      const answer = await ok(app.request(PLATFORM, "POST", `/global/companies/${C}/pay-subscription-waafi`, PHONE), { approved: 200, declined: 400, cut: 504 }[how]);
      expect(answer.text).not.toContain(API_KEY);
      expect(app.waafi.asked).toHaveLength(1);
      expect(app.waafi.asked[0]).toMatchObject({ service: "API_PURCHASE", params: { merchantUid: "M-P", transactionInfo: { amount: 59.5 } } });
      const changes = changesOf(before, await app.rows());
      const [payment] = changes.platform_payment.added;
      const [attempt] = changes.platform_waafipay_transactions.added;
      expect([changes.platform_payment.added.length, changes.platform_waafipay_transactions.added.length]).toEqual([1, 1]);
      expect(attempt).toMatchObject({ company_id: C, amount: 59.5, payment_id: payment.id, reference_id: payment.reference_id });
      expect(payment).toMatchObject({ company_id: C, type: "SUBSCRIPTION", method: "WAAFIPAY", amount: 59.5, discount_amount: 0 });
      expect(answer.body?.data).toMatchObject({ paymentId: payment.id, referenceId: payment.reference_id });
      const audit = (changes.audit_log?.added ?? []).map((r) => [r.action, r.entity_id, r.company_id]);
      if (how === "approved") {
        const [membership, ...more] = changes.company_membership.added;
        expect(more).toEqual([]);
        expect(membership).toMatchObject({ company_id: C, plan_version_id: VERSION, start_date: "2027-01-20T00:00:00", end_date: "2027-02-20T00:00:00" });
        expect([payment.status, payment.membership_id, attempt.status]).toEqual(["PAID", membership.id, "COMPLETED"]);
        expect(audit).toEqual([["SUBSCRIPTION_PAYMENT_COMPLETED", payment.id, C]]);
      } else {
        expect(Object.keys(changes).sort()).toEqual([...(how === "cut" ? ["audit_log"] : []), "platform_payment", "platform_waafipay_transactions"]);
        expect([payment.status, payment.membership_id, attempt.status]).toEqual(how === "cut" ? ["PENDING", null, "PENDING"] : ["FAILED", null, "CANCELLED"]);
        expect(audit).toEqual(how === "cut" ? [[expect.any(String), "PLATFORM_PAYMENT_OUTCOME_UNKNOWN", C]] : []);
      }
    },
  })),
  {
    title: "a write of what a Company is billed with an id that cannot be decoded: 500 for platform staff, 403 for every other role, 401 for nobody, and no row changes",
    async run(app: SaveRouteApp) {
      const bad = "%E0%A4%A";
      const before = await app.rows();
      for (const path of [`${bad}/one-time-payment`, `${bad}/subscription-payment`, `${bad}/pay-subscription-waafi`, `${bad}/payments/${PLATFORM_PAYMENT.asked}/mark-paid`, `${C}/payments/${bad}/mark-paid`, `${bad}/waafi-settle/${REF.platformChecking}`, `${D}/waafi-settle/${bad}`]) {
        const send = (who: Actor | null) => app.request(who, "POST", `/global/companies/${path}`, { amount: 75.25, ...PHONE, ...REASON });
        expect((await ok(send(PLATFORM), 500)).body, path).toEqual({ error: "Something went wrong!", message: "Internal server error" });
        for (const who of [ADMIN, MANAGER, AMINA, OWNER]) expect(said(await ok(send(who), 403)), path).toBe("Access denied. Insufficient permissions.");
        expect((await ok(send(null), 401)).body, path).toMatchObject({ code: "NO_TOKEN" });
      }
      expect(changesOf(before, await app.rows())).toEqual({});
      expect(app.waafi.asked).toEqual([]);
    },
  },
  {
    // Not a recorded read: the answer holds the stand-in's address, whose port changes on every run.
    title: "GET /admin/settings/waafipay: each Company's admin reads its own settings, and no key",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      for (const [who, merchantUid, apiUserId, account, token] of [[ADMIN, "M-C", "user-c", CASH.mobile, CALLBACK.token], [D_ADMIN, "M-D", "user-d", CASH.foreign, "callback-token-of-d"]] as const) {
        const answer = await app.request(who, "GET", "/admin/settings/waafipay");
        expect({ status: answer.status, body: answer.body }).toEqual({
          status: 200,
          body: {
            success: true,
            data: {
              configured: true, cryptoConfigured: true, merchantUid, apiUserId, environment: "SANDBOX", apiUrl: app.waafi.url, defaultCurrency: "USD", defaultAccountId: account, apiKeyConfigured: true, lastVerifiedAt: null,
              webhookUrlHint: expect.stringMatching(new RegExp(`/api/v1/webhooks/waafipay/callback\\?token=${token}$`)), webhookSecretConfigured: true, webhookSigningSecretConfigured: true,
            },
          },
        });
        for (const key of [API_KEY, CALLBACK.signing]) expect(answer.text).not.toContain(key);
      }
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    // Not a recorded read either, for the same reason; who is refused it is recorded (`reads`).
    title: "GET /global/settings/integrations/waafipay: platform staff read the platform's settings, and no API key",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      // Not vi.stubEnv: undoing it would undo the harness's own settings too.
      const kept = process.env.API_PUBLIC_URL;
      process.env.API_PUBLIC_URL = "https://api.example.test/";
      try {
        const answer = await app.request(PLATFORM, "GET", "/global/settings/integrations/waafipay");
        expect({ status: answer.status, body: answer.body }).toEqual({
          status: 200,
          body: {
            success: true,
            data: {
              scope: "platform", configured: true, cryptoConfigured: true, waafiEnabled: true, merchantUid: "M-P", apiUserId: "user-p", hasApiKey: true, environment: "SANDBOX", apiUrl: app.waafi.url, webhookSecret: CALLBACK.platform,
              webhookUrlHint: `https://api.example.test/api/v1/webhooks/waafipay/platform?token=${CALLBACK.platform}`, lastVerifiedAt: null,
            },
          },
        });
        for (const key of [API_KEY, CALLBACK.signing]) expect(answer.text).not.toContain(key);
      } finally {
        if (kept === undefined) delete process.env.API_PUBLIC_URL;
        else process.env.API_PUBLIC_URL = kept;
      }
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    title: "the platform's WaafiPay and WhatsApp settings: every other role and nobody signed in are refused each route, and no read a Company's admin can ask gives a value of theirs",
    async run(app: SaveRouteApp) {
      const verify = "verify-token-of-the-platform";
      await app.raw.$executeRawUnsafe(`UPDATE platform_integration_settings SET whatsapp_webhook_verify_token = '${verify}'`);
      const at = "/global/settings/integrations";
      const platforms = [CALLBACK.platform, verify, "M-P", "user-p"];
      const before = await app.rows();
      for (const [method, path] of [["GET", "/waafipay"], ["PUT", "/waafipay"], ["POST", "/waafipay/test"], ["GET", "/whatsapp"], ["PUT", "/whatsapp"], ["POST", "/whatsapp/web/connect"], ["POST", "/whatsapp/web/disconnect"]] as const) {
        const body = method === "GET" ? undefined : { enabled: true, merchantUid: "M-NEW", apiUserId: "user-new", apiKey: "the-new-api-key" };
        for (const who of [ADMIN, MANAGER, AMINA, OWNER, null]) {
          const answer = await ok(app.request(who, method, `${at}${path}`, body), who ? 403 : 401);
          expect(answer.body, `${method} ${path}`).toMatchObject(who ? { error: "Access denied. Insufficient permissions." } : { code: "NO_TOKEN" });
          for (const value of platforms) expect(answer.text, `${method} ${path}`).not.toContain(value);
        }
      }
      expect(changesOf(before, await app.rows())).toEqual({});
      expect(app.waafi.asked).toEqual([]);
      // Platform staff are given them, so an answer that held one would be seen below.
      expect((await ok(app.request(PLATFORM, "GET", `${at}/whatsapp`))).text).toContain(verify);

      // Every read of the application that names no record, asked by the Company's admin.
      const inventory = JSON.parse(fs.readFileSync(path.join(__dirname, "../../../../scripts/m2/route-inventory.json"), "utf8")) as { nestServed: Array<{ route: string }>; groups: Array<{ paths: string[] }> };
      const asked = [...new Set([...inventory.nestServed.map((r) => r.route), ...inventory.groups.flatMap((g) => g.paths)])].filter((r) => /^GET \/api\/v1\/(?!webhooks\/)[^:]+$/.test(r));
      expect(asked).toEqual(expect.arrayContaining(["GET /api/v1/admin/settings/waafipay", "GET /api/v1/admin/settings/whatsapp", "GET /api/v1/admin/buildings"]));
      let answered = 0;
      for (const route of asked) {
        const answer = await app.request(ADMIN, "GET", route.slice("GET /api/v1".length));
        if (answer.status === 200) answered++;
        for (const value of platforms) expect(answer.text, route).not.toContain(value);
      }
      expect(answered).toBeGreaterThan(50);
    },
  },
  {
    title: "saving and testing the WaafiPay settings writes no key to a log",
    async run(app: SaveRouteApp) {
      const lines: string[] = [];
      const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(inspect(a, { depth: 20, maxStringLength: null }))));
      try {
        for (const answers of ["approved", "declined"] as const) {
          app.waafi.answers = answers;
          for (const [who, method, path] of [[ADMIN, "PUT", "/admin/settings/waafipay"], [ADMIN, "POST", "/admin/settings/waafipay/test"], [PLATFORM, "PUT", "/global/settings/integrations/waafipay"], [PLATFORM, "POST", "/global/settings/integrations/waafipay/test"]] as const) {
            const answer = await app.request(who, method, path, { merchantUid: "M-NEW", apiUserId: "user-new", apiKey: "the-new-api-key", webhookSigningSecret: "the-new-signing-secret" });
            expect([path, answer.status, answer.text.includes("the-new-")]).toEqual([path, answers === "approved" ? 200 : 400, false]);
          }
        }
      } finally {
        for (const spy of spies) spy.mockRestore();
      }
      expect(lines.length).toBeGreaterThan(0); // the failures were logged, so the log was read
      expect(lines.filter((l) => l.includes("the-new-"))).toEqual([]);
    },
  },
];

const GROUP = new RegExp(`^\\w+ /api/v1/(${[
  "(admin|manager)/accounting/payments/",
  "(admin|manager)/financial/(payments(/|$)|owner-invoice-payments(/|$)|owner-payments$|tenants/:tenantId/payment-context$|waafipay/availability$|owner-invoices/:ownerInvoiceId/payments$|invoices/:invoiceId/(pay-waafi|waafi-status|waafi-cancel|waafi-settle)(/|$))",
  "manager/financials$",
  "(admin|manager)/pos/ledger/:tenantId/payments$",
  "(admin|manager)/(supplier-accounts|bulk-utility-bills)/(bills/)?(:billId/payments$|payments/)",
  "(admin|manager)/settings/waafipay(/|$)",
  "global/companies/(billing$|:id/(memberships$|one-time-payment|subscription-payment|pay-subscription-waafi|payments/|waafi-settle/))",
  "global/payments(/|$)",
  "global/settings/integrations/waafipay(/|$)",
  "tenant/invoices/:invoiceId/(pay-waafi|waafi-cancel)(/|$)",
  "webhooks/",
].join("|")})`);

// ------------------------------------------------------------------ the reads of Payments (ADR-060)

const WRONG_ROLE = { why: "a tenant is refused", actor: AMINA };
const NOBODY_SIGNED_IN = { why: "nobody signed in", actor: null };
const MANAGER_ON_ADMIN = { why: "a manager is refused the admin mount", actor: MANAGER, mounts: ["admin" as const] };
const OF_D = [
  { why: "another Company's admin", actor: D_ADMIN, mounts: ["admin" as const] },
  { why: "another Company's manager", actor: D_MANAGER, mounts: ["manager" as const] },
];
const ofPayment = (id: string) => ({ params: { paymentId: id } });
/** What every read of one Payment is asked: the other Building's and the other Company's too. */
const ONE_PAYMENT = [
  { why: "a payment into the bank", ...ofPayment(PAYMENT.cash) },
  { why: "a payment WaafiPay took", ...ofPayment(PAYMENT.waafi) },
  { why: "a cancelled payment", ...ofPayment(PAYMENT.cancelled) },
  { why: "a payment of a Building this manager has not", ...ofPayment(PAYMENT.bakara) },
  { why: "a cancelled payment of a Building this manager has not", ...ofPayment(PAYMENT.bakaraCancelled) },
  { why: "another Company's payment", ...ofPayment(PAYMENT.foreign) },
  { why: "bad input: an id that is none", ...ofPayment("nonsense") },
  { why: "a manager of another Building", actor: OTHER_MANAGER, mounts: ["manager" as const], ...ofPayment(PAYMENT.cash) },
  ...[...OF_D, MANAGER_ON_ADMIN, WRONG_ROLE, NOBODY_SIGNED_IN].map((a) => ({ ...a, ...ofPayment(PAYMENT.cash) })),
];
const ofStatus = (invoiceId: string, referenceId: string) => ({ params: { invoiceId, referenceId } });
/** The module gate stops saves only: a read passes it. */
const OF_S = [
  { why: "the admin of a Company whose Property Management is suspended", actor: S_ADMIN, mounts: ["admin" as const] },
  { why: "the manager of a Company whose Property Management is suspended", actor: S_MANAGER, mounts: ["manager" as const] },
];
const ANYONE_ELSE = [{ why: "a manager of another Building", actor: OTHER_MANAGER, mounts: ["manager" as const] }, ...OF_D, ...OF_S, MANAGER_ON_ADMIN, WRONG_ROLE, NOBODY_SIGNED_IN];
const ofOwnerPayment = (of: keyof typeof made) => ({ params: madeId("paymentId", of) });
/** What every read of one Owner Invoice's payment is asked. */
const ONE_OWNER_PAYMENT = [
  { why: "a payment into the bank", ...ofOwnerPayment("ownerPayment") },
  { why: "a cancelled payment", ...ofOwnerPayment("ownerPaymentCancelled") },
  { why: "a payment of a Building this manager has not", ...ofOwnerPayment("ownerPaymentBakara") },
  { why: "another Company's payment", ...ofOwnerPayment("ownerPaymentForeign") },
  { why: "bad input: an id that is none", ...ofPayment("nonsense") },
  ...ANYONE_ELSE.map((a) => ({ ...a, ...ofOwnerPayment("ownerPayment") })),
];
const ofTenant = (id: string) => ({ params: { tenantId: id } });
/** Everyone the global mount refuses. */
const NOT_PLATFORM: ReadAsk[] = [{ why: "a Company's admin is refused", actor: ADMIN }, { why: "a manager is refused", actor: MANAGER }, WRONG_ROLE, { why: "an Owner is refused", actor: OWNER }, NOBODY_SIGNED_IN];
/** What the platform's list of payments is asked, as a page and as a file. */
const PLATFORM_PAYMENTS: ReadAsk[] = [
  { why: "all of them" },
  { why: "of one Company", query: `companyId=${D}` },
  { why: "of one kind", query: "type=ONE_TIME" },
  { why: "paid", query: "status=PAID" },
  { why: "by WaafiPay", query: "method=WAAFIPAY" },
  { why: "between two days", query: "from=2026-11-25&to=2026-12-06" },
  { why: "two a page, the second page", query: "page=2&limit=2" },
  { why: "of a Company nobody has", query: `companyId=${NOBODY}` },
  { why: "bad input: a status that is none", query: "status=NONE" },
  { why: "bad input: a page size over the most", query: "limit=101" },
  { why: "bad input: a day that is none", query: "from=none" },
  ...NOT_PLATFORM,
];
const reads: ReadRouteCase[] = [
  // What platform staff are answered holds the stand-in's address, whose port changes on every run: `also`.
  { route: "GET /settings/integrations/waafipay", mounts: ["global"], asks: NOT_PLATFORM },
  {
    // An attempt already settled, so no ask changes a table. What a read of an open attempt settles, and that nobody else's read does: `also`.
    route: "GET /financial/invoices/:invoiceId/waafi-status/:referenceId",
    asks: [
      { why: "a payment WaafiPay took", ...ofStatus(INVOICE.waafi, REF.waafi) },
      { why: "under another Invoice of the Company", ...ofStatus(INVOICE.due, REF.waafi) },
      { why: "under an Invoice of a Building this manager has not", ...ofStatus(INVOICE.bakara, REF.waafi) },
      { why: "under another Company's Invoice", ...ofStatus(INVOICE.foreign, REF.waafi) },
      { why: "bad input: a reference that is none", ...ofStatus(INVOICE.waafi, "nonsense") },
      { why: "bad input: an Invoice that is none", ...ofStatus("nonsense", REF.waafi) },
      { why: "a manager of another Building", actor: OTHER_MANAGER, mounts: ["manager" as const], ...ofStatus(INVOICE.waafi, REF.waafi) },
      ...[...OF_D, ...OF_S, MANAGER_ON_ADMIN, WRONG_ROLE, NOBODY_SIGNED_IN].map((a) => ({ ...a, ...ofStatus(INVOICE.waafi, REF.waafi) })),
    ],
  },
  {
    route: "GET /financial/payments",
    asks: [
      { why: "the first page" },
      { why: "the cancelled ones too", query: "includeCancelled=true" },
      { why: "the cancelled ones only", query: "status=CANCELLED" },
      { why: "paid in full", query: "status=PAID" },
      { why: "paid in full or in part", query: "statusGroup=PAID_OR_PARTIAL" },
      { why: "of one Building", query: `buildingId=${HODAN}` },
      { why: "of one Unit", query: `unitId=${UNIT.owned}` },
      { why: "of one tenant", query: `tenantId=${TENANT.owned}` },
      { why: "into one Cash & Bank Account", query: `accountId=${CASH.mobile}` },
      { why: "of one billing month", query: "month=11&year=2026" },
      { why: "paid between two days", query: "dateFrom=2026-10-01&dateTo=2026-10-31" },
      { why: "searched by receipt number", query: "search=7101" },
      { why: "one a page, the second page", query: "page=2&limit=1" },
      { why: "of a Building this manager has not", query: `buildingId=${BAKARA}` },
      { why: "of a Unit of a Building this manager has not", query: `unitId=${UNIT.bakara}` },
      { why: "of a tenant of a Building this manager has not", query: `tenantId=${TENANT.bakara}` },
      { why: "of a Unit of a Building this manager has not, beside his own Building", query: `unitId=${UNIT.bakara}&buildingId=${HODAN}` },
      { why: "searched by the receipt number of a payment of a Building this manager has not", query: "search=7104" },
      { why: "another Company's Building", query: `buildingId=${D_BUILDING}` },
      { why: "another Company's Unit", query: `unitId=${UNIT.foreign}` },
      { why: "another Company's tenant", query: `tenantId=${TENANT.foreign}` },
      { why: "another Company's account", query: `accountId=${CASH.foreign}` },
      { why: "bad input: a status that is none", query: "status=nonsense" },
      { why: "bad input: a page size over the most", query: "limit=101" },
      { why: "bad input: a month that is none", query: "month=13" },
      { why: "a manager of another Building sees its own only", actor: OTHER_MANAGER, mounts: ["manager"] },
      ...OF_D, MANAGER_ON_ADMIN, WRONG_ROLE, NOBODY_SIGNED_IN,
    ],
  },
  { route: "GET /financial/payments/:paymentId", asks: ONE_PAYMENT },
  {
    // What the payment form opens with. A tenant who leases in two Buildings: `also`. The handler reads the open Invoices
    // with no ORDER BY, so their order is PostgreSQL's own and is not compared.
    route: "GET /financial/tenants/:tenantId/payment-context",
    unordered: ["data.openInvoices"],
    asks: [
      { why: "a tenant with a lease and open Invoices", ...ofTenant(TENANT.owned) },
      { why: "from a day, for three months", ...ofTenant(TENANT.owned), query: "periodStart=2027-01-01&rentMonths=3" },
      { why: "bad input: a day and a number of months that are none", ...ofTenant(TENANT.owned), query: "periodStart=nonsense&rentMonths=0" },
      { why: "a tenant of a Building this manager has not", ...ofTenant(TENANT.bakara) },
      { why: "another Company's tenant", ...ofTenant(TENANT.foreign) },
      { why: "bad input: a tenant that is none", ...ofTenant("nonsense") },
      { why: "bad input: an id that cannot be decoded", params: { tenantId: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { tenantId: "%E0%A4%A" } },
      ...ANYONE_ELSE.map((a) => ({ ...a, ...ofTenant(TENANT.owned) })),
    ],
  },
  { route: "GET /financial/payments/:paymentId/receipt-context", asks: ONE_PAYMENT, writes: { email_templates: "+3" } }, // the Company's templates are made at the first message
  {
    route: "GET /financial/owner-invoice-payments",
    asks: [
      { why: "the first page" },
      { why: "the cancelled ones too", query: "includeCancelled=true" },
      { why: "of one Owner", query: `ownerId=${OWNER.id}` },
      { why: "searched by reference", query: "search=REF-27" },
      { why: "searched by the Owner's name", query: "search=nimco" },
      { why: "one a page, the second page", query: "page=2&limit=1&includeCancelled=true" },
      { why: "of an Owner of a Building this manager has not", query: `ownerId=${BAKARA_OWNER.id}` },
      { why: "of an Owner Invoice nobody has", query: `ownerInvoiceId=${NOBODY}` },
      { why: "another Company's Owner", query: `ownerId=${D_OWNER.id}` },
      { why: "bad input: an Owner id that is none", query: "ownerId=nonsense" },
      { why: "bad input: a page size over the most", query: "limit=101" },
      ...ANYONE_ELSE,
    ],
  },
  { route: "GET /financial/owner-invoice-payments/:paymentId", asks: ONE_OWNER_PAYMENT },
  { route: "GET /financial/owner-invoice-payments/:paymentId/message-context", asks: ONE_OWNER_PAYMENT },
  {
    // The Owners with what the Company holds for each, and the last entries of each one's ledger.
    route: "GET /financial/owner-payments",
    asks: [
      { why: "the first page" },
      { why: "searched by name", query: "search=NIMCO" },
      { why: "searched by the name of an Owner of a Building this manager has not", query: "search=luul" },
      { why: "searched by the name of another Company's Owner", query: "search=fartun" },
      { why: "one a page, the second page", query: "page=2&limit=1" },
      { why: "bad input: a page that is none", query: "page=0" },
      ...ANYONE_ELSE,
    ],
  },
  { route: "GET /financial/waafipay/availability", asks: [{ why: "a Company with WaafiPay set up" }, { why: "bad input: a query it does not read", query: `companyId=${S}` }, ...ANYONE_ELSE] },
  {
    // The money of the manager's own Buildings. It names no Building: one named in the query changes nothing.
    route: "GET /financials",
    mounts: ["manager"],
    asks: [
      { why: "this month" },
      { why: "of one month", query: "periodMode=month&month=2026-11" },
      { why: "of one year", query: "periodMode=year&year=2026" },
      { why: "of all time", query: "periodMode=all" },
      { why: "between two days", query: "from=2026-10-01&to=2026-11-30" },
      { why: "of a Building this manager has not", query: `buildingId=${BAKARA}` },
      { why: "another Company's Building", query: `buildingId=${D_BUILDING}` },
      { why: "bad input: a month that is none", query: "periodMode=month&month=nonsense" },
      ...ANYONE_ELSE.filter((a) => !("mounts" in a) || a.mounts[0] === "manager"),
      { why: "an admin is refused the manager mount", actor: ADMIN },
    ],
  },
  {
    route: "GET /settings/waafipay",
    mounts: ["admin"],
    asks: [
      { why: "a Company with nothing set up", actor: S_ADMIN },
      { why: "bad input: another Company named in the query changes nothing", actor: S_ADMIN, query: `companyId=${C}` },
      MANAGER_ON_ADMIN, WRONG_ROLE, NOBODY_SIGNED_IN,
    ],
  },
  // What the platform bills the Companies (platform staff only).
  { route: "GET /companies/billing", mounts: ["global"], asks: [{ why: "every Company" }, { why: "bad input: a query it does not read", query: `companyId=${D}` }, ...NOT_PLATFORM] },
  {
    route: "GET /companies/:id/memberships",
    mounts: ["global"],
    asks: [
      { why: "a Company with a plan", params: { id: C } },
      { why: "a Company with none", params: { id: D } },
      { why: "a Company nobody has", params: { id: NOBODY } },
      { why: "bad input: an id that is not an id", params: { id: "not-an-id" } },
      { why: "bad input: an id that cannot be decoded", params: { id: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { id: "%E0%A4%A" } },
      ...NOT_PLATFORM.map((a) => ({ ...a, params: { id: C } })),
    ],
  },
  { route: "GET /payments", mounts: ["global"], asks: PLATFORM_PAYMENTS },
  { route: "GET /payments/export", mounts: ["global"], asks: PLATFORM_PAYMENTS },
  {
    route: "GET /payments/:id",
    mounts: ["global"],
    asks: [
      { why: "asked for, not paid", params: { id: PLATFORM_PAYMENT.asked } },
      { why: "by WaafiPay, not answered yet", params: { id: PLATFORM_PAYMENT.waafi } },
      { why: "paid, at a promo code's discount, with its membership", params: { id: PLATFORM_PAYMENT.paid } },
      { why: "a payment nobody has", params: { id: NOBODY } },
      { why: "bad input: an id that is not an id", params: { id: "not-an-id" } },
      { why: "bad input: an id that cannot be decoded", params: { id: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { id: "%E0%A4%A" } },
      ...NOT_PLATFORM.map((a) => ({ ...a, params: { id: PLATFORM_PAYMENT.waafi } })),
    ],
  },
  // The providers' addresses, opened with GET: nobody is signed in, and no message without a signature is believed.
  {
    route: "GET /waafipay/callback",
    mounts: ["webhooks"],
    asks: [
      { why: "nobody signed in and no token" },
      { why: "with the Company's token", query: `token=${CALLBACK.token}` },
      { why: "bad input: a token nobody has", query: "token=none" },
      { why: "an admin's sign-in opens nothing", actor: ADMIN },
    ],
  },
  {
    route: "GET /waafipay/platform",
    mounts: ["webhooks"],
    asks: [
      { why: "nobody signed in and no token" },
      { why: "with the platform's token and no reference", query: `token=${CALLBACK.platform}` },
      { why: "a Company's token", query: `token=${CALLBACK.token}` },
      { why: "bad input: a token nobody has", query: "token=none" },
      { why: "the platform's own staff without the token", actor: PLATFORM },
    ],
  },
  {
    // Hormuud may report a delivery with GET as with POST: the last ask is one, and it is saved.
    route: "GET /hormuud/dlr",
    mounts: ["webhooks"],
    writes: { sms_message: "~1" },
    asks: [
      { why: "nobody signed in and no token" },
      { why: "bad input: a token nobody has", query: "token=none&MessageID=sms-1&DLRStatus=Delivered" },
      { why: "an admin's sign-in opens nothing", actor: ADMIN, query: "MessageID=sms-1&DLRStatus=Delivered" },
      { why: "with the Company's token and no message", query: `token=${CALLBACK.dlr}` },
      { why: "another Company's token", query: "token=delivery-token-of-d&MessageID=sms-1&DLRStatus=Delivered" },
      { why: "a message that does not exist", query: `token=${CALLBACK.dlr}&MessageID=sms-none&DLRStatus=Delivered` },
      { why: "a message delivered", query: `token=${CALLBACK.dlr}&MessageID=sms-1&DLRStatus=Delivered&DLRTime=2026-12-09T08:00:00.000Z` },
    ],
  },
];

/**
 * The module gate, on every save: the Company with its Property Management suspended is refused by the gate itself on
 * every route of a PM mount. Any other route has no such gate, so there that Company is answered as another Company is.
 */
const PM_GATED = /^\S+ \/financial\/(invoices|payments|owner-invoices|owner-invoice-payments)(\/|$)/;
const ungated = (c: SaveRouteCase, foreign: string) => (c.strangers && foreign in c.strangers ? c.strangers[foreign] : ([404, "Payment not found"] as [number, string]));
const asked = cases.map((c) => (PM_GATED.test(c.route) ? c : { ...c, strangers: { ...c.strangers, [NO_PM_ADMIN]: ungated(c, FOREIGN_ADMIN), [NO_PM_MANAGER]: ungated(c, FOREIGN_MANAGER) } }));

const NOT_SIGNED_IN = { who: "nobody signed in", actor: null, status: 401, error: "Access denied. No token provided." };
proveSaveRoutes({
  name: "payments",
  group: GROUP,
  mounts: {
    admin: { actor: ADMIN, strangers: [{ who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: "Payment not found" }, { who: NO_PM_ADMIN, actor: S_ADMIN, ...MODULE_DISABLED }, { who: "a manager", actor: MANAGER, status: 403, error: "Access denied. Insufficient permissions." }, NOT_SIGNED_IN] },
    manager: { actor: MANAGER, strangers: [{ who: FOREIGN_MANAGER, actor: D_MANAGER, status: 404, error: "Payment not found" }, { who: NO_PM_MANAGER, actor: S_MANAGER, ...MODULE_DISABLED }, { who: OTHER_BUILDING, actor: OTHER_MANAGER, status: 403, error: "Building not in your assignments" }, { who: "a tenant", actor: AMINA, status: 403, error: "Access denied. Insufficient permissions." }] },
    tenant: { actor: AMINA, strangers: [{ who: FOREIGN_TENANT, actor: D_TENANT, status: 404, error: "Invoice not found" }, { who: "an admin", actor: ADMIN, status: 403, error: "Access denied. Insufficient permissions." }] },
    global: { actor: PLATFORM, strangers: [...([["a Company's admin", ADMIN], ["a manager", MANAGER], ["a tenant", AMINA], ["an Owner", OWNER]] as const).map(([who, actor]) => ({ who, actor, status: 403, error: "Access denied. Insufficient permissions." })), NOT_SIGNED_IN] },
    webhooks: { actor: null, strangers: [] },
  },
  seed,
  cases: asked,
  also,
  named: {},
  reads: {
    recording: path.join(__dirname, "__recordings__", "payment-reads.json"),
    cases: reads,
  },
});
