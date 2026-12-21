/**
 * LEASE DISCOUNTS LOWER THE INVOICED RENT, BY REAL REQUESTS ON A REAL POSTGRESQL: a lease saved or edited with a discount,
 * and the Invoice made from it by hand, in the automatic run and in the bulk run, on the admin and the manager mount. How
 * each case is proved is in src/test-support/pg-save-routes.ts. The months of a whole lease are in
 * src/test-support/lease-discount-billing-cases.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import { expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import { changesOf, day, proveSaveRoutes, type Actor, type Row, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";

const C = hexId(0xc0b);
const D = hexId(0xd0b); // another Company
const staff = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa000 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = staff(1, "Ahmed", "ADMIN", C);
const MANAGER = staff(2, "Hassan", "MANAGER", C);
const D_ADMIN = staff(4, "Farah", "ADMIN", D);
const D_MANAGER = staff(5, "Liban", "MANAGER", D);
const BUILDING = hexId(0xb01);
const D_BUILDING = hexId(0xb03);
const VACANT = hexId(0x1001);
const TENANT = hexId(0x2001);
const PERCENT10 = hexId(0x4001); // 500 a month from 1 December 2026, the month the clock stands in
const PLAIN = hexId(0x4002);
const DEPOSIT = 300;

async function seed(app: SaveRouteApp) {
  const at = { updated_at: day("2026-11-20") };
  for (const [id, building, admin, manager] of [[C, BUILDING, ADMIN, MANAGER], [D, D_BUILDING, D_ADMIN, D_MANAGER]] as const) {
    await app.insert("company", { id, name: id, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
    await app.insert("company_settings", { id, company_id: id, ...at });
    await app.insert("platform_entitlements", { id, company_id: id, capability: "pm", source: "plan", status: "active", starts_on: day("2026-01-01"), ...at });
    for (const u of [admin, manager]) await app.insert("user", { id: u.id, company_id: id, email: u.email, name: u.name, role: u.role, is_active: true, ...at });
    await app.insert("building", { id: building, company_id: id, name: building, ...at });
    await app.insert("staff_assignment", { id: building, company_id: id, user_id: manager.id, building_id: building, role: "MANAGER", is_active: true, ...at });
  }
  await app.insert("core_persons", { id: TENANT, company_id: C, kind: "INDIVIDUAL", origin: "RECORDED", name: "Amina", ...at });
  await app.insert("tenant", { id: TENANT, company_id: C, person_id: TENANT, display_name: "Amina", is_active: true, ...at });
  for (const id of [VACANT, PERCENT10, PLAIN]) {
    const status = id === VACANT ? "AVAILABLE" : "OCCUPIED";
    await app.insert("unit", { id, company_id: C, building_id: BUILDING, unit_number: id.slice(-4), floor_number: 1, status, ...at });
    await app.insert("pm_rental_profiles", { id, unit_id: id, company_id: C, status, ...at });
    await app.insert("pm_unit_letting_guards", { id, company_id: C });
    if (id === VACANT) continue;
    const discount = id === PERCENT10 ? { discount_type: "PERCENTAGE", discount_amount: 10 } : {};
    await app.insert("lease", { id, company_id: C, unit_id: id, status: "ACTIVE", start_date: day("2026-12-01"), end_date: day("2027-02-28"), number_of_months: 3, rent_amount: 500, security_deposit: DEPOSIT, billing_period_months: 1, payment_frequency: "MONTHLY", currency: "USD", ...discount, ...at });
    await app.insert("lease_tenant", { id, company_id: C, lease_id: id, tenant_id: TENANT, role: "PRIMARY", is_active: true, ...at });
    for (const [i, from, to] of [[1, "2026-12-01", "2026-12-31"], [2, "2027-01-01", "2027-01-31"], [3, "2027-02-01", "2027-02-28"]] as const) {
      await app.insert("rent_schedule", { id: `${id.slice(0, -1)}${id === PLAIN ? "a" : "b"}${i}`, company_id: C, lease_id: id, period_start_date: day(from), period_end_date: day(to), due_date: day(from), expected_amount: id === PERCENT10 ? 450 : 500, ...at });
    }
  }
}

const NOTE = "Full rent 500.00, lease discount (10%) 50.00, rent charged 450.00.";
const invoiced = (rows: Row[]) => rows.map((r) => ({ lease: r.lease_id, rent: r.rent_amount, deposit: r.security_deposit_amount, total: r.total_amount, notes: r.notes })).sort((a, b) => (String(a.lease) < String(b.lease) ? -1 : 1));
const amounts = (rows: Row[]) => rows.sort((a, b) => (String(a.period_start_date) < String(b.period_start_date) ? -1 : 1)).map((r) => r.expected_amount);
const month = { periodStartDate: "2026-12-01", periodEndDate: "2026-12-31", dueDate: "2026-12-05" };
const strangers = (admin: [number, string | RegExp], manager = admin) => ({ [FOREIGN_ADMIN]: admin, [FOREIGN_MANAGER]: manager });
const FOREIGN_ADMIN = "another Company's admin";
const FOREIGN_MANAGER = "another Company's manager";

const cases: SaveRouteCase[] = [
  {
    route: "POST /units/:unitId/leases",
    params: { unitId: VACANT },
    body: { startDate: "2026-12-01", endDate: "2027-02-28", numberOfMonths: 3, rentAmount: 500, status: "ACTIVE", discountType: "FIXED", discountAmount: 100, tenants: [{ tenantId: TENANT }] },
    status: 201,
    writes: { lease: "+1", lease_tenant: "+1", rent_schedule: "+3", unit: "~1", pm_rental_profiles: "~1", pm_unit_letting_guards: "~1", core_unit_events: "+1" },
    audit: { action: "CREATE", entity_type: "LEASE" },
    saved: ({ changes }) => expect(amounts(changes.rent_schedule.added), "1,500 less 100").toEqual([466.67, 466.67, 466.66]),
    strangers: strangers([404, "Unit not found"]),
    refuses: [],
  },
  {
    route: "PUT /leases/:leaseId",
    params: { leaseId: PLAIN },
    body: { discountType: "PERCENTAGE", discountAmount: 10 },
    status: 200,
    writes: { lease: "~1", core_unit_events: "+1", rent_schedule: "~3" },
    audit: { action: "UPDATE", entity_type: "LEASE", entity_id: PLAIN },
    saved: ({ changes }) => expect(amounts(changes.rent_schedule.changed.map((c) => c.after))).toEqual([450, 450, 450]),
    strangers: strangers([404, "Lease not found"]),
    refuses: [],
  },
  {
    route: "PUT /leases/:leaseId",
    params: { leaseId: PERCENT10 },
    body: { discountType: "NONE" },
    status: 200,
    writes: { lease: "~1", core_unit_events: "+1", rent_schedule: "~3" },
    audit: { action: "UPDATE", entity_type: "LEASE", entity_id: PERCENT10 },
    saved: ({ changes }) => expect(amounts(changes.rent_schedule.changed.map((c) => c.after))).toEqual([500, 500, 500]),
    strangers: strangers([404, "Lease not found"]),
    refuses: [],
  },
  {
    route: "POST /financial/invoices",
    body: { tenantId: TENANT, unitId: PERCENT10, leaseId: PERCENT10, includeRent: true, rentAmount: 450, includeSecurityDeposit: true, rentPeriod: "MONTHLY", notes: "Counter", ...month },
    status: 201,
    writes: { invoice: "+1", document_number_counter: "+1" },
    audit: [],
    saved: ({ changes }) => expect(invoiced(changes.invoice.added)).toEqual([{ lease: PERCENT10, rent: 450, deposit: DEPOSIT, total: 750, notes: `Counter\n${NOTE}` }]),
    strangers: strangers([400, "Tenant not found"]),
    refuses: [],
  },
];

/** The two runs, on the discounted lease and the plain one beside it; then the lease changes and its Invoice does not. */
async function runs(app: SaveRouteApp) {
  const before = await app.rows();
  const auto = await app.request(ADMIN, "POST", "/admin/financial/invoices/auto-generate", {});
  expect(auto.body?.data.createdCount, auto.text).toBe(2);
  const december = changesOf(before, await app.rows()).invoice.added;
  expect(invoiced(december)).toEqual([
    { lease: PERCENT10, rent: 450, deposit: null, total: 450, notes: `Auto-generated from lease rent\n${NOTE}` },
    { lease: PLAIN, rent: 500, deposit: null, total: 500, notes: "Auto-generated from lease rent" },
  ]);

  const selections = [PERCENT10, PLAIN].map((leaseId) => ({ leaseId, includeBackRent: false, includeSecurityDeposit: true }));
  const bulk = await app.request(MANAGER, "POST", "/manager/financial/invoices/bulk-generate", { periodStart: "2027-01-01", periodEnd: "2027-01-31", selections });
  expect(bulk.body?.data.createdCount, bulk.text).toBe(2);
  const january = (await app.rows()).invoice.filter((i) => !december.some((d) => d.id === i.id));
  expect(invoiced(january)).toEqual([
    { lease: PERCENT10, rent: 450, deposit: DEPOSIT, total: 750, notes: `Bulk-generated invoice\n${NOTE}` },
    { lease: PLAIN, rent: 500, deposit: DEPOSIT, total: 800, notes: "Bulk-generated invoice" },
  ]);

  const made = (await app.rows()).invoice;
  expect((await app.request(ADMIN, "PUT", `/admin/leases/${PERCENT10}`, { discountType: "NONE" })).status).toBe(200);
  const after = await app.rows();
  expect(after.invoice, "no Invoice already made changes").toEqual(made);
  expect(amounts(after.rent_schedule.filter((s) => s.lease_id === PERCENT10)), "only February is not invoiced yet").toEqual([450, 450, 500]);
}

/** Both runs ask for December at the same moment. */
async function twoRunsAtOnce(app: SaveRouteApp) {
  const ask = () => app.request(ADMIN, "POST", "/admin/financial/invoices/auto-generate", {});
  const answers = await Promise.all([ask(), ask()]);
  expect(answers.map((a) => a.status)).toEqual([201, 201]);
  expect(invoiced((await app.rows()).invoice).map((i) => [i.lease, i.rent])).toEqual([[PERCENT10, 450], [PLAIN, 500]]);
}

/**
 * The automatic run invoicing December at 450 while the lease form is saved without its discount, both held at the
 * schedules. December's schedule ends at the rent its Invoice charges; the months not invoiced at the full rent.
 */
async function invoicedWhileTheFormIsSaved(app: SaveRouteApp) {
  const race = await app.atOnce("rent_schedule", [
    () => app.request(ADMIN, "POST", "/admin/financial/invoices/auto-generate", {}),
    () => app.request(ADMIN, "PUT", `/admin/leases/${PERCENT10}`, { discountType: "NONE" }),
  ]);
  expect(race.answers.map((a) => a.status)).toEqual([201, 200]);
  const after = await app.rows();
  const [december] = after.invoice.filter((i) => i.lease_id === PERCENT10);
  expect(december.rent_amount).toBe(450);
  expect(amounts(after.rent_schedule.filter((s) => s.lease_id === PERCENT10)), "December follows its Invoice").toEqual([450, 500, 500]);
  expect(race.waited, "both were waiting to write the schedules").toBe(2);
}

/** What the invoice form is given: the rent of the period it asks about. */
async function formIsGivenTheDiscountedRent(app: SaveRouteApp) {
  for (const [actor, mount] of [[ADMIN, "admin"], [MANAGER, "manager"]] as const) {
    const answer = await app.request(actor, "GET", `/${mount}/financial/tenants/${TENANT}/payment-context?periodStart=2027-01-01&rentMonths=3`);
    const of = (id: string) => answer.body?.data.apartments.find((a: Row) => a.leaseId === id);
    expect(of(PERCENT10), mount).toMatchObject({ rentAmount: 500, periodRentAmount: 1350, periodFullRent: 1500, periodRentDiscount: 150 });
    expect(of(PLAIN), mount).toMatchObject({ rentAmount: 500, periodRentAmount: 1500 });
    expect(of(PLAIN)).not.toHaveProperty("periodFullRent");
  }
}

proveSaveRoutes({
  name: "lease_discount_billing",
  group: /^(POST \/api\/v1\/(admin|manager)\/(units\/:unitId\/leases|financial\/invoices)|PUT \/api\/v1\/(admin|manager)\/leases\/:leaseId)$/,
  mounts: {
    admin: { actor: ADMIN, strangers: [{ who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: "Lease not found" }] },
    manager: { actor: MANAGER, strangers: [{ who: FOREIGN_MANAGER, actor: D_MANAGER, status: 404, error: "Lease not found" }] },
  },
  seed,
  cases,
  also: [
    { title: "the automatic run and the bulk run charge the discounted rent, and a later change of discount leaves their Invoices alone", run: runs },
    { title: "two automatic runs at once bill the month once, at the discounted rent", run: twoRunsAtOnce },
    { title: "the invoice form is given the discounted rent of the period it asks about", run: formIsGivenTheDiscountedRent },
    { title: "a month invoiced while the lease form is saved without its discount: its schedule follows its Invoice", run: invoicedWhileTheFormIsSaved },
  ],
  named: {},
});
