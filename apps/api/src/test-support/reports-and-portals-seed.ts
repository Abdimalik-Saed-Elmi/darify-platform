/**
 * THE ROWS THE READS OF REPORTS, DASHBOARDS AND PORTALS ARE ASKED ON (ADR-060, lane 5). One seed, so that every report and
 * portal is asked about the same letting: two Companies, and in the first two Buildings, two Owners, three Tenants.
 *
 * Every row that a list is ordered by has a time of its own, and every amount is different, so an answer that takes a row
 * from the wrong Building, Owner, Tenant or Company cannot look like the right one. Every name and number is invented.
 */
import { hexId } from "@/test-support/pg-race";
import { day, type Actor, type SaveRouteApp } from "@/test-support/pg-save-routes";

export const C = hexId(0xc1a); // Hamar Homes
export const D = hexId(0xd1a); // another Company
const person = (n: number, name: string, role: string, companyId: string | null): Actor => ({ id: hexId(0xa100 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
export const ADMIN = person(1, "Ahmed", "ADMIN", C);
export const MANAGER = person(2, "Hassan", "MANAGER", C); // of HODAN
export const OTHER_MANAGER = person(3, "Yusuf", "MANAGER", C); // of BAKARA
export const D_ADMIN = person(4, "Farah", "ADMIN", D);
export const D_MANAGER = person(5, "Liban", "MANAGER", D);
export const PLATFORM = person(6, "Sahra", "GLOBAL_ADMIN", null);
export const AMINA = person(7, "Amina", "TENANT", C); // of h1
export const CALI = person(8, "Cali", "TENANT", C); // of h2
export const D_TENANT = person(9, "Deeqa", "TENANT", D);
export const NIMCO = person(10, "Nimco", "PROPERTY_OWNER", C); // owns h1
export const LUUL = person(11, "Luul", "PROPERTY_OWNER", C); // owns b1
export const D_OWNER = person(12, "Fartun", "PROPERTY_OWNER", D);
export const UTIL = person(13, "Warsame", "UTILITY_ADMIN", C); // the water company's login
export const D_UTIL = person(14, "Sagal", "UTILITY_ADMIN", D);
const PEOPLE = [ADMIN, MANAGER, OTHER_MANAGER, D_ADMIN, D_MANAGER, PLATFORM, AMINA, CALI, D_TENANT, NIMCO, LUUL, D_OWNER, UTIL, D_UTIL];

export const HODAN = hexId(0xb11);
export const BAKARA = hexId(0xb12);
export const D_BUILDING = hexId(0xb13);
/** h1: Nimco's, let to Amina. h2: let to Cali since November. h3: empty since September. b1: in BAKARA, Luul's. foreign: D's. */
const KEYS = ["h1", "h2", "b1", "foreign"] as const;
export type Key = (typeof KEYS)[number];
const ids = (from: number) => Object.fromEntries(KEYS.map((k, i) => [k, hexId(from + i)])) as Record<Key, string>;
export const UNIT = { ...ids(0x1101), h3: hexId(0x1109) };
export const TENANT = { ...ids(0x2101), left: hexId(0x2109) };
export const LEASE = { ...ids(0x4101), ended: hexId(0x4108), pending: hexId(0x4109) };
const PERSON = ids(0x3101);
const buildingOf = (k: Key) => ({ h1: HODAN, h2: HODAN, b1: BAKARA, foreign: D_BUILDING })[k];
const companyOf = (k: Key) => (k === "foreign" ? D : C);
const RENT: Record<Key, number> = { h1: 400, h2: 250.5, b1: 270, foreign: 260 };

export const INVOICE = { h1Oct: hexId(0x7101), h1Nov: hexId(0x7102), h1Dec: hexId(0x7103), h2Dec: hexId(0x7104), b1Dec: hexId(0x7105), foreign: hexId(0x7106), cancelled: hexId(0x7107) };
export const PAYMENT = { h1Oct: hexId(0x7201), h1Nov: hexId(0x7202), h2Dec: hexId(0x7203), b1Dec: hexId(0x7204), foreign: hexId(0x7205) };
export const CASH = { bank: hexId(0x8101), mobile: hexId(0x8102), foreign: hexId(0x8103) };
const METHOD = { own: hexId(0x8201), foreign: hexId(0x8202) };
export const CATEGORY = { repairs: hexId(0x8301), cleaning: hexId(0x8302), foreign: hexId(0x8303) };
const EXPENSE = { pump: hexId(0x8401), soap: hexId(0x8402), roof: hexId(0x8403), foreign: hexId(0x8404), cancelled: hexId(0x8405) };
export const REQUEST = { h1Pump: hexId(0x8501), h2Door: hexId(0x8502), b1Roof: hexId(0x8503), foreign: hexId(0x8504), hall: hexId(0x8505), h1Done: hexId(0x8506) };
const PROVIDER = { power: hexId(0x8601), waterCo: hexId(0x8602), foreignCo: hexId(0x8603) };
const CUSTOMER = { h1: hexId(0x8701), h2: hexId(0x8702), foreign: hexId(0x8703) };
export const BILL = { h1Nov: hexId(0x8801), h1Oct: hexId(0x8802), h1Draft: hexId(0x8803), h2Nov: hexId(0x8804), foreign: hexId(0x8805) };
export const BATCH = { rent: hexId(0x8901), foreign: hexId(0x8902) };
const SUPPLY = { gloves: hexId(0x9001), foreign: hexId(0x9002) };
const [PLAN, VERSION, MEMBERSHIP] = [hexId(0x9101), hexId(0x9102), hexId(0x9103)];
/** Ids the app makes in the seed. */
export const made = { nimcoDec: "", nimcoNov: "", nimcoPaid: "", luulNov: "", luulPaid: "", foreignInvoice: "", foreignPaid: "" };

export async function seed(app: SaveRouteApp): Promise<void> {
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  /** A time of its own for each row of a table, a minute apart. */
  let minute = 0;
  const on = (date: string) => new Date(day(date).getTime() + 60_000 * ++minute);

  await add("subscription_plan", { id: PLAN, name: "Growth", monthly_price: 80, setup_price: 0, max_buildings: 5, max_staff_users: 10, created_at: on("2026-01-01"), ...at });
  await add("subscription_plan_version", { id: VERSION, plan_id: PLAN, version: 1, monthly_price: 49.5, setup_price: 0, price_per_extra_building: 10, max_buildings: 1, max_staff_users: 10, effective_from: day("2026-01-01") });
  for (const [id, name, since] of [[C, "Hamar Homes", "2026-01-01"], [D, "Banadir Homes", "2026-12-01"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, created_at: on(since), ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day("2026-01-01"), utility_supplier_version: 1, ...at });
    await add("platform_entitlements", { id, company_id: id, capability: "pm", source: "plan", status: "active", starts_on: day("2026-01-01"), ...at });
    for (const kind of ["INVOICE", "RECEIPT"]) await add("document_number_counter", { id: `${kind}-${id}`, company_id: id, kind, period: kind === "INVOICE" ? "26" : "2026", last_number: 0, ...at });
  }
  await add("company_membership", { id: MEMBERSHIP, company_id: C, plan_id: PLAN, plan_version_id: VERSION, start_date: day("2026-11-20"), end_date: day("2026-12-20"), status: "ACTIVE", ...at });
  await app.raw.$executeRawUnsafe(`UPDATE company SET current_plan_id = '${PLAN}', current_membership_id = '${MEMBERSHIP}' WHERE id = '${C}'`);
  // The platform's one settings row, as on the live platform: without it the first request of any kind makes it.
  await add("platform_integration_settings", { id: C, ...at });
  for (const u of PEOPLE) await add("user", { id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, created_at: on("2026-01-02"), ...at });

  for (const [id, company_id, name, manager] of [[HODAN, C, "Hodan Towers", MANAGER], [BAKARA, C, "Bakara Plaza", OTHER_MANAGER], [D_BUILDING, D, "Lido House", D_MANAGER]] as const) {
    await add("building", { id, company_id, name, floors: 3, created_at: on("2026-01-03"), ...at });
    await add("staff_assignment", { id, company_id, user_id: manager.id, building_id: id, role: "MANAGER", is_active: true, ...at });
  }
  const logins: Record<Key, Actor | null> = { h1: AMINA, h2: CALI, b1: null, foreign: D_TENANT };
  const owners: Partial<Record<Key, Actor>> = { h1: NIMCO, b1: LUUL, foreign: D_OWNER };
  for (const key of KEYS) {
    const [company_id, id] = [companyOf(key), UNIT[key]];
    await add("unit", { id, company_id, building_id: buildingOf(key), unit_number: key.toUpperCase(), floor_number: 1, status: "OCCUPIED", created_at: on("2026-01-04"), ...at });
    await add("pm_rental_profiles", { id, unit_id: id, company_id, status: "OCCUPIED", monthly_rent: RENT[key], ...at });
    await add("pm_unit_letting_guards", { id, company_id });
    await add("core_persons", { id: PERSON[key], company_id, kind: "INDIVIDUAL", origin: "RECORDED", name: `Tenant of ${key}`, phone: `+25261555010${KEYS.indexOf(key)}`, ...at });
    await add("tenant", { id: TENANT[key], company_id, person_id: PERSON[key], user_id: logins[key]?.id ?? null, display_name: `Tenant of ${key}`, contact_phone: `+25261555010${KEYS.indexOf(key)}`, contact_email: `${key}@example.test`, is_active: true, created_at: on("2026-01-05"), ...at });
    await add("lease", { id: LEASE[key], company_id, unit_id: id, contract_number: `L-${key}`, status: "ACTIVE", start_date: day(key === "h2" ? "2026-11-01" : "2026-01-01"), end_date: day(key === "h2" ? "2027-10-31" : "2026-12-31"), rent_amount: RENT[key], billing_period_months: 1, currency: "USD", created_at: on("2026-01-06"), ...at });
    await add("lease_tenant", { id: LEASE[key], company_id, lease_id: LEASE[key], tenant_id: TENANT[key], role: "PRIMARY", ...at });
    const owner = owners[key];
    if (!owner) continue;
    await add("core_persons", { id: owner.id, company_id, user_id: owner.id, kind: "INDIVIDUAL", origin: "RECORDED", name: owner.name, ...at });
    await add("ownership", { id, company_id, unit_id: id, owner_id: owner.id, person_id: owner.id, start_date: day("2025-01-01"), is_active: true, occupancy_type: "RENTAL", created_at: on("2026-01-07"), ...at });
    await add("pm_management_mandates", { id, company_id, unit_id: id, ownership_id: id, representative_owner_user_id: owner.id, representative_person_id: owner.id, start_date: day("2025-01-01"), is_active: true, ...at });
    await add("unit_fee_settings", { id, company_id, unit_id: id, mandate_id: id, service_fee_type: "PERCENTAGE", service_fee_value: 10, ...at });
  }
  // h3 is empty: its Lease ended in September, and one is waiting to start.
  await add("unit", { id: UNIT.h3, company_id: C, building_id: HODAN, unit_number: "H3", floor_number: 2, status: "AVAILABLE", created_at: on("2026-01-08"), ...at });
  await add("pm_rental_profiles", { id: UNIT.h3, unit_id: UNIT.h3, company_id: C, status: "AVAILABLE", monthly_rent: 310, ...at });
  await add("pm_unit_letting_guards", { id: UNIT.h3, company_id: C });
  await add("core_persons", { id: TENANT.left, company_id: C, kind: "INDIVIDUAL", origin: "RECORDED", name: "Bile", phone: "+252615550109", ...at });
  await add("tenant", { id: TENANT.left, company_id: C, person_id: TENANT.left, display_name: "Bile", contact_phone: "+252615550109", is_active: true, created_at: on("2026-01-09"), ...at });
  for (const [id, status, start, end] of [[LEASE.ended, "TERMINATED", "2026-02-01", "2026-09-30"], [LEASE.pending, "PENDING", "2027-01-01", "2027-12-31"]]) {
    await add("lease", { id, company_id: C, unit_id: UNIT.h3, contract_number: `L-${status}`, status, start_date: day(start), end_date: day(end), rent_amount: 310, billing_period_months: 1, currency: "USD", created_at: on("2026-01-10"), ...at });
    await add("lease_tenant", { id, company_id: C, lease_id: id, tenant_id: TENANT.left, role: "PRIMARY", ...at });
  }
  for (const [n, key, month, paid, status] of [[1, "h1", "10", 400, "PAID"], [2, "h1", "11", 150.5, "PARTIALLY_PAID"], [3, "h1", "12", 0, "OVERDUE"], [4, "h2", "12", 100.5, "PARTIALLY_PAID"], [5, "b1", "12", 70, "PARTIALLY_PAID"], [6, "foreign", "12", 60, "PARTIALLY_PAID"]] as const) {
    await add("rent_schedule", { id: hexId(0x6100 + n), company_id: companyOf(key), lease_id: LEASE[key], period_start_date: day(`2026-${month}-01`), period_end_date: day(`2026-${month}-28`), due_date: day(`2026-${month}-05`), expected_amount: RENT[key], paid_amount: paid, status, ...at });
  }

  await add("account", { id: CASH.bank, company_id: C, name: "Main bank", type: "BANK", balance: 0, created_at: on("2026-01-11"), ...at });
  await add("account", { id: CASH.mobile, company_id: C, name: "EVC wallet", type: "MOBILE_MONEY", balance: 0, created_at: on("2026-01-11"), ...at });
  await add("account", { id: CASH.foreign, company_id: D, name: "Other bank", type: "BANK", balance: 0, created_at: on("2026-01-11"), ...at });
  await add("payment_method", { id: METHOD.own, company_id: C, name: "Bank transfer", ...at });
  await add("payment_method", { id: METHOD.foreign, company_id: D, name: "Bank transfer", ...at });

  const prisma = (await import("@/lib/prisma")).default;
  const { ensureChartOfAccounts } = await import("@/services/books/books.service");
  for (const company of [C, D]) await ensureChartOfAccounts(prisma, company);

  // The Invoices: h1 paid in October, partly in November, not at all in December; h2, b1 and D's partly.
  for (const [id, key, month, water, extra] of [
    [INVOICE.h1Oct, "h1", "10", 0, {}], [INVOICE.h1Nov, "h1", "11", 0, {}], [INVOICE.h1Dec, "h1", "12", 9, {}],
    [INVOICE.h2Dec, "h2", "12", 0, {}], [INVOICE.b1Dec, "b1", "12", 0, {}], [INVOICE.foreign, "foreign", "12", 0, {}],
    [INVOICE.cancelled, "h1", "09", 0, { status: "CANCELLED" }],
  ] as const) {
    const total = RENT[key] + water;
    await add("invoice", {
      id, company_id: companyOf(key), invoice_number: `T-${id.slice(-4)}`, lease_id: LEASE[key], unit_id: UNIT[key], tenant_id: TENANT[key], building_id: buildingOf(key), rent_amount: RENT[key], water_amount: water || null, total_amount: total, balance: total, status: "OVERDUE",
      invoice_date: day(`2026-${month}-01`), due_date: day(`2026-${month}-05`), period_start_date: day(`2026-${month}-01`), period_end_date: day(`2026-${month}-28`), created_at: on(`2026-${month}-01`), ...extra, ...at,
    });
  }
  const { recordPaymentInBooks, syncInvoiceBooks } = await import("@/services/financial/rent-postings.service");
  const { postCashAndBank } = await import("@/services/financial/cash-and-bank-posting.service");
  await prisma.$transaction(async (tx) => {
    for (const [name, invoiceId] of Object.entries(INVOICE)) if (name !== "cancelled") await syncInvoiceBooks(tx, { companyId: name === "foreign" ? D : C, invoiceId });
  });
  for (const [name, key, amount, accountId, date] of [["h1Oct", "h1", 400, CASH.bank, "2026-10-04"], ["h1Nov", "h1", 150.5, CASH.mobile, "2026-11-06"], ["h2Dec", "h2", 100.5, CASH.bank, "2026-12-02"], ["b1Dec", "b1", 70, CASH.bank, "2026-12-03"], ["foreign", "foreign", 60, CASH.foreign, "2026-12-04"]] as const) {
    const companyId = companyOf(key);
    await prisma.$transaction(async (tx) => {
      const payment = await tx.financialPayment.create({
        data: { id: PAYMENT[name], companyId, invoiceId: INVOICE[name], tenantId: TENANT[key], unitId: UNIT[key], leaseId: LEASE[key], amount, billedAmount: amount, allocatedRent: amount, receiptNumber: `R-${PAYMENT[name].slice(-4)}`, paymentMonth: date.slice(0, 7), paidAt: day(date), accountId, paymentMethodId: key === "foreign" ? METHOD.foreign : METHOD.own, createdAt: on(date) },
      });
      await postCashAndBank(tx, { companyId, entries: [{ accountId, type: "CREDIT", amount }], referenceType: "PAYMENT", referenceId: payment.id });
      await recordPaymentInBooks(tx, { companyId, payment, allocation: { RENT: amount, SECURITY_DEPOSIT: 0, WATER: 0, ELECTRICITY: 0, WASTE: 0 } });
    });
  }

  // What was mended, and what it cost.
  for (const [id, company_id, building_id, unit_id, title, status, priority, date, done] of [
    [REQUEST.h1Pump, C, HODAN, UNIT.h1, "Pump is loud", "OPEN", "URGENT", "2026-12-08", null], [REQUEST.h2Door, C, HODAN, UNIT.h2, "Door does not lock", "IN_PROGRESS", "HIGH", "2026-12-05", null],
    [REQUEST.b1Roof, C, BAKARA, UNIT.b1, "Roof leaks", "OPEN", "MEDIUM", "2026-12-07", null], [REQUEST.foreign, D, D_BUILDING, UNIT.foreign, "Window broken", "OPEN", "LOW", "2026-12-06", null],
    [REQUEST.hall, C, HODAN, null, "Hall light", "CANCELLED", "LOW", "2026-11-10", null], [REQUEST.h1Done, C, HODAN, UNIT.h1, "Tap drips", "COMPLETED", "LOW", "2026-11-12", "2026-11-14"],
  ] as const) {
    const created = on(date);
    await add("maintenance_request", { id, company_id, building_id, unit_id, title, description: `${title}, reported by phone`, status, priority, reported_at: created, created_at: created, completed_at: done && day(done), reported_by_id: company_id === D ? D_ADMIN.id : ADMIN.id, assigned_to_id: building_id === HODAN ? MANAGER.id : null, ...at });
  }
  for (const [id, company_id, name] of [[CATEGORY.repairs, C, "Repairs"], [CATEGORY.cleaning, C, "Cleaning"], [CATEGORY.foreign, D, "Repairs"]]) await add("expense_category", { id, company_id, name, ...at });
  for (const [id, company_id, building_id, category_id, title, amount, date, extra] of [
    [EXPENSE.pump, C, HODAN, CATEGORY.repairs, "New tap", 35.25, "2026-11-14", { maintenance_request_id: REQUEST.h1Done, unit_id: UNIT.h1 }], [EXPENSE.soap, C, HODAN, CATEGORY.cleaning, "Soap", 12.4, "2026-12-02", {}],
    [EXPENSE.roof, C, BAKARA, CATEGORY.repairs, "Roof sheets", 88.8, "2026-12-07", { maintenance_request_id: REQUEST.b1Roof, unit_id: UNIT.b1 }], [EXPENSE.foreign, D, D_BUILDING, CATEGORY.foreign, "Glass", 17.6, "2026-12-06", { maintenance_request_id: REQUEST.foreign }],
    [EXPENSE.cancelled, C, HODAN, CATEGORY.repairs, "Typed twice", 500, "2026-12-03", { cancelled_at: day("2026-12-04"), cancel_reason: "Typed twice" }],
  ] as const) {
    await add("expense", { id, company_id, building_id, category_id, title, amount, expense_date: day(date), created_at: on(date), account_id: company_id === D ? CASH.foreign : CASH.bank, ...extra, ...at });
  }

  // Utilities: the in-house power, bought in bulk for each Building and billed on; and the water company's own bills.
  for (const [id, company_id, name, type, own] of [[PROVIDER.power, C, "Own power", "ELECTRICITY", true], [PROVIDER.waterCo, C, "Hodan Water", "WATER", false], [PROVIDER.foreignCo, D, "Lido Water", "WATER", false]] as const) {
    await add("utility_company", { id, company_id, name, type, is_own_company_utility: own, rate_per_unit: own ? 0.4 : 2, unit_label: own ? "KW" : "m³", is_active: true, created_at: on("2026-01-12"), ...at });
  }
  for (const [u, p] of [[UTIL, PROVIDER.waterCo], [D_UTIL, PROVIDER.foreignCo]] as const) {
    await app.raw.$executeRawUnsafe(`UPDATE "user" SET utility_company_id = '${p}' WHERE id = '${u.id}'`);
    await add("user_utility_company", { user_id: u.id, utility_company_id: p });
  }
  await add("supplier", { id: hexId(0x9201), company_id: C, name: "Juba Power Supply", ...at });
  await app.raw.$executeRawUnsafe(`UPDATE utility_company SET supplier_id = '${hexId(0x9201)}', buying_rate = 0.25 WHERE id = '${PROVIDER.power}'`);
  const { createBulkUtilityBillTx } = await import("@/services/utility/bulk-utility-bill.service");
  await prisma.$transaction(async (tx) => {
    for (const [buildingId, month, usage, totalAmount] of [[HODAN, "11", 600, 150], [BAKARA, "11", 240, 60]] as const) {
      await createBulkUtilityBillTx(tx, { companyId: C, utilityCompanyId: PROVIDER.power, buildingId, bill: { periodStart: day(`2026-${month}-01`), periodEnd: day(`2026-${month}-28`), usage, totalAmount, billDate: day(`2026-${month}-28`) } });
    }
  });
  for (const [n, key, units, amount, invoice_id] of [[1, "h1", 500, 200, INVOICE.h1Dec], [2, "b1", 100, 40, INVOICE.b1Dec]] as const) {
    await add("utility_charge", { id: hexId(0x9300 + n), company_id: C, unit_id: UNIT[key], lease_id: LEASE[key], tenant_id: TENANT[key], utility_company_id: PROVIDER.power, type: "ELECTRICITY", period_start: day("2026-11-01"), period_end: day("2026-11-28"), previous_reading: 0, current_reading: units, units_used: units, rate_per_unit: 0.4, amount, invoice_id, ...at });
  }
  for (const [id, key, p] of [[CUSTOMER.h1, "h1", PROVIDER.waterCo], [CUSTOMER.h2, "h2", PROVIDER.waterCo], [CUSTOMER.foreign, "foreign", PROVIDER.foreignCo]] as const) {
    await add("utility_customer", { id, company_id: companyOf(key), utility_company_id: p, unit_id: UNIT[key], building_id: buildingOf(key), tenant_id: TENANT[key], house_no: key, customer_name: `Tenant of ${key}`, area: "Hodan", is_active: true, created_at: on("2026-01-13"), ...at });
  }
  for (const [id, n, key, customer, p, status, month, amount, extra] of [
    [BILL.h1Oct, "0001", "h1", CUSTOMER.h1, PROVIDER.waterCo, "PAID", "10", 21, { paid_at: day("2026-10-20"), paid_amount: 21, paid_method: "CASH" }], [BILL.h1Nov, "0002", "h1", CUSTOMER.h1, PROVIDER.waterCo, "SENT", "11", 22.5, { sent_at: day("2026-11-30") }],
    [BILL.h1Draft, "0003", "h1", CUSTOMER.h1, PROVIDER.waterCo, "DRAFT", "12", 23.75, {}], [BILL.h2Nov, "0004", "h2", CUSTOMER.h2, PROVIDER.waterCo, "SENT", "11", 24, { sent_at: day("2026-11-30") }],
    [BILL.foreign, "0005", "foreign", CUSTOMER.foreign, PROVIDER.foreignCo, "SENT", "11", 25.25, { sent_at: day("2026-11-30") }],
  ] as const) {
    await add("utility_bill", {
      id, bill_number: `Bill-26-${n}`, utility_company_id: p, utility_customer_id: customer, company_id: companyOf(key), unit_id: UNIT[key], tenant_id: TENANT[key], status, issue_date: day(`2026-${month}-28`), due_date: day(`2026-${month}-28`), billing_period_start: day(`2026-${month}-01`), billing_period_end: day(`2026-${month}-28`),
      previous_reading: 40, current_reading: 40 + amount / 2, units_used: amount / 2, rate_per_unit: 2, unit_label: "m³", usage_cost: amount, previous_balance: 0, total_amount: amount, created_at: on(`2026-${month}-28`), ...extra, ...at,
    });
  }

  // Messages sent: a batch to Hodan's Tenants, one to a Bakara Tenant that failed, a reminder, and D's.
  for (const [id, company_id, building_id, by] of [[BATCH.rent, C, HODAN, ADMIN], [BATCH.foreign, D, D_BUILDING, D_ADMIN]] as const) await add("sms_batch", { id, company_id, building_id, message_body: "Rent is due", sender_id_snapshot: "HAMAR", recipient_scope: "BUILDING_TENANTS", recipient_count: 2, created_by_id: by.id, created_at: on("2026-12-01") });
  for (const [n, company_id, building_id, batch_id, to, status, date, extra] of [
    [1, C, HODAN, BATCH.rent, "0", "DELIVERED", "2026-12-01", { delivered_at: day("2026-12-02"), source: "BULK", notification_type: "RENT_DUE_REMINDER", user_id: AMINA.id }], [2, C, HODAN, BATCH.rent, "1", "FAILED", "2026-12-01", { failure_reason: "No route", source: "BULK", notification_type: "RENT_DUE_REMINDER", user_id: CALI.id }],
    [3, C, BAKARA, null, "2", "FAILED", "2026-12-05", { failure_reason: "Wrong number", source: "AUTOMATION" }], [4, C, null, null, "8", "SENT", "2026-12-10", {}], [5, D, D_BUILDING, BATCH.foreign, "3", "FAILED", "2026-12-02", { failure_reason: "Blocked", source: "BULK" }],
    [6, C, HODAN, null, "0", "DELIVERED", "2026-11-04", { delivered_at: day("2026-11-04"), source: "AUTOMATION", notification_type: "RENT_OVERDUE", user_id: AMINA.id }],
  ] as const) {
    await add("sms_message", { id: hexId(0x9400 + n), company_id, building_id, batch_id, to_phone: `25261555010${to}`, body: "Rent is due", sender_id: "HAMAR", status, sent_at: day(date), created_by_id: company_id === D ? D_ADMIN.id : ADMIN.id, created_at: on(date), ...extra });
  }

  // Reminders about an Invoice: h2 and b1 paid within days of theirs, h1 did not.
  for (const [n, company_id, invoice, to, date] of [[1, C, INVOICE.h2Dec, "1", "2026-12-01"], [2, C, INVOICE.b1Dec, "2", "2026-12-01"], [3, C, INVOICE.h1Dec, "0", "2026-12-06"], [4, D, INVOICE.foreign, "3", "2026-12-01"]] as const) {
    await add("outbound_message", { id: hexId(0x9500 + n), company_id, channel: "SMS", status: "SENT", to: `25261555010${to}`, body: "Rent is due", related_type: "INVOICE", related_id: invoice, sent_by_id: company_id === D ? D_ADMIN.id : ADMIN.id, created_at: on(date), ...at });
  }

  // Supplies on the shelf: 40 gloves at 0.50, of which 4 were used.
  for (const [id, company_id, quantity, cost, by] of [[SUPPLY.gloves, C, 40, 0.5, ADMIN], [SUPPLY.foreign, D, 10, 0.7, D_ADMIN]] as const) {
    await add("inventory_category", { id, company_id, name: "Cleaning", ...at });
    await add("unit_of_measure", { id, company_id, name: "Piece", ...at });
    await add("inventory_item", { id, company_id, name: "Gloves", category_id: id, base_unit_id: id, quantity_on_hand: quantity, minimum_stock_level: 0, is_active: true, stock_opened_at: day("2026-11-01"), created_at: on("2026-11-01"), ...at });
    await add("stock_batch", { id, company_id, item_kind: "SUPPLY", item_id: id, source: "OPENING", received_at: day("2026-11-01"), quantity_received: quantity, quantity_left: quantity, cost_per_unit: cost, total_cost: quantity * cost, recorded_by_id: by.id, created_at: on("2026-11-01"), ...at });
  }

  // Owner Invoices: Nimco's December (60 owed) and November (45, paid), Luul's November (27.50, paid) and D's (21, paid).
  const owner = await import("@/services/owner-invoice/owner-invoice.service");
  const charge = async (who: Actor, unitId: string, month: string, rate: number) => (await owner.createOwnerInvoice({ companyId: who.companyId!, ownerId: who.id, month, invoiceDate: day(`${month}-01`), lines: [{ unitId, rate }], scope: null })).id;
  const pay = async (who: Actor, invoiceId: string, amount: number, date: string) =>
    (await owner.recordOwnerInvoicePayment({ companyId: who.companyId!, invoiceId, amount, source: "ACCOUNT", accountId: who.companyId === D ? CASH.foreign : CASH.bank, paymentMethodId: who.companyId === D ? METHOD.foreign : METHOD.own, reference: `ref-${amount}`, paidAt: day(date), scope: null })).id;
  made.nimcoDec = await charge(NIMCO, UNIT.h1, "2026-12", 60);
  made.nimcoNov = await charge(NIMCO, UNIT.h1, "2026-11", 45);
  made.nimcoPaid = await pay(NIMCO, made.nimcoNov, 45, "2026-12-05");
  made.luulNov = await charge(LUUL, UNIT.b1, "2026-11", 27.5);
  made.luulPaid = await pay(LUUL, made.luulNov, 27.5, "2026-12-06");
  made.foreignInvoice = await charge(D_OWNER, UNIT.foreign, "2026-11", 21);
  made.foreignPaid = await pay(D_OWNER, made.foreignInvoice, 21, "2026-12-05");
  // An Account Statement goes by when a row was made, which is the real clock here: each takes the day its money moved.
  for (const table of ["financial_payment", "owner_invoice_payment"]) await app.raw.$executeRawUnsafe(`UPDATE account_transaction t SET created_at = p.paid_at FROM ${table} p WHERE t.reference_id = p.id`);
}
