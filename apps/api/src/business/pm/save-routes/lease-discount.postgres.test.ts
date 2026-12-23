/**
 * THE DISCOUNT OF A LEASE, BY REAL REQUESTS ON A REAL POSTGRESQL: what the two lease saves take and refuse, on the admin
 * and the manager mount, and what the database itself refuses (migrations 0002 and 0007). How each case is proved is in
 * src/test-support/pg-save-routes.ts. The rule without a database is in src/validation/admin/lease/lease-discount.test.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import { expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import { day, proveSaveRoutes, type Actor, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";

const C = hexId(0xc07);
const D = hexId(0xd07); // another Company
const staff = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa000 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = staff(1, "Ahmed", "ADMIN", C);
const MANAGER = staff(2, "Hassan", "MANAGER", C);
const D_ADMIN = staff(4, "Farah", "ADMIN", D);
const D_MANAGER = staff(5, "Liban", "MANAGER", D);
const BUILDING = hexId(0xb01);
const D_BUILDING = hexId(0xb03);
const VACANT = hexId(0x1001);
const TENANT = hexId(0x2001);
/** Each on a Unit of its own, named by what it holds. */
const LEASE = { plain: hexId(0x4002), none: hexId(0x4003), fixed50: hexId(0x4004), fixed150: hexId(0x4005), percent10: hexId(0x4006) };
const HOLDS: Record<string, { discount_type?: string; discount_amount?: number }> = {
  [LEASE.plain]: {},
  [LEASE.none]: { discount_type: "NONE" },
  [LEASE.fixed50]: { discount_type: "FIXED", discount_amount: 50 },
  [LEASE.fixed150]: { discount_type: "FIXED", discount_amount: 150 },
  [LEASE.percent10]: { discount_type: "PERCENTAGE", discount_amount: 10 },
};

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
  for (const id of [VACANT, ...Object.values(LEASE)]) {
    const status = id === VACANT ? "AVAILABLE" : "OCCUPIED";
    await app.insert("unit", { id, company_id: C, building_id: BUILDING, unit_number: id.slice(-4), floor_number: 1, status, ...at });
    await app.insert("pm_rental_profiles", { id, unit_id: id, company_id: C, status, ...at });
    await app.insert("pm_unit_letting_guards", { id, company_id: C });
  }
  for (const id of Object.values(LEASE)) {
    await app.insert("lease", { id, company_id: C, unit_id: id, status: "ACTIVE", start_date: day("2026-01-01"), end_date: day("2026-12-31"), rent_amount: 400, billing_period_months: 1, currency: "USD", ...HOLDS[id], ...at });
    await app.insert("lease_tenant", { id, company_id: C, lease_id: id, tenant_id: TENANT, role: "PRIMARY", is_active: true, ...at });
  }
}

/** Every pair the database must refuse, written past the application. */
async function databaseRefuses(app: SaveRouteApp) {
  const set = (type: string, amount: string) => app.raw.$executeRawUnsafe(`UPDATE lease SET discount_type = ${type}, discount_amount = ${amount} WHERE id = '${LEASE.plain}'`);
  await expect(set("NULL", "50"), "no type, with an amount").rejects.toThrow(/lease_discount_amount_needs_a_type/);
  for (const [type, amount] of [["'NONE'", "50"], ["'PERCENTAGE'", "101"], ["'PERCENTAGE'", "NULL"], ["'FIXED'", "-1"]]) {
    await expect(set(type, amount), `${type} ${amount}`).rejects.toThrow(/lease_discount_amount_agrees_with_discount_type/);
  }
  for (const amount of ["NULL", "0"]) expect(await set("NULL", amount)).toBe(1);
  // The rules beside it in 0002 compare a type in the same way, so each needs a type column that cannot be empty.
  const types = await app.raw.$queryRawUnsafe<Array<{ t: string; n: string }>>(
    `SELECT table_name AS t, is_nullable AS n FROM information_schema.columns WHERE table_schema = current_schema() AND (table_name, column_name) IN
     (('financial_payment', 'discount_type'), ('promo_code', 'discount_type'), ('unit_fee_settings', 'service_fee_type'), ('company_override', 'kind')) ORDER BY 1`);
  expect(types.map((r) => `${r.t} ${r.n}`)).toEqual(["company_override NO", "financial_payment NO", "promo_code NO", "unit_fee_settings NO"]);
}

const FOREIGN_ADMIN = "another Company's admin";
const FOREIGN_MANAGER = "another Company's manager";
const NEW = { startDate: "2026-12-01", endDate: "2027-02-28", rentAmount: 300, tenants: [{ tenantId: TENANT }] };
const CREATED = { lease: "+1", lease_tenant: "+1", rent_schedule: "+3", unit: "~1", pm_rental_profiles: "~1", pm_unit_letting_guards: "~1", core_unit_events: "+1" };
const create = (sent: Record<string, unknown>, row: Record<string, unknown>, expected: number[], refuses: SaveRouteCase["refuses"] = []): SaveRouteCase => ({
  route: "POST /units/:unitId/leases",
  params: { unitId: VACANT },
  body: { ...NEW, status: "ACTIVE", ...sent },
  status: 201,
  writes: CREATED,
  audit: { action: "CREATE", entity_type: "LEASE" },
  saved({ changes }) {
    expect(changes.lease.added[0]).toMatchObject({ unit_id: VACANT, rent_amount: 300, ...row });
    // The rent schedules hold the rent after the discount.
    expect(changes.rent_schedule.added.map((r) => r.expected_amount).sort().reverse()).toEqual(expected);
  },
  strangers: { [FOREIGN_ADMIN]: [404, "Unit not found"], [FOREIGN_MANAGER]: [404, "Unit not found"] },
  refuses,
});
const edit = (leaseId: string, body: Record<string, unknown>, row: Record<string, unknown>, more: Partial<SaveRouteCase> = {}): SaveRouteCase => ({
  route: "PUT /leases/:leaseId",
  params: { leaseId },
  body,
  status: 200,
  writes: { lease: "~1", core_unit_events: "+1" }, // every edit records the Unit's state again
  audit: { action: "UPDATE", entity_type: "LEASE", entity_id: leaseId },
  saved: ({ changes }) => expect(changes.lease.changed[0].after).toMatchObject({ id: leaseId, rent_amount: 400, ...row }),
  refuses: [],
  ...more,
});
const badNew = (why: string, sent: Record<string, unknown>, error: string) => ({ why, body: { ...NEW, ...sent }, status: 400, error });
const badEdit = (why: string, leaseId: string, body: Record<string, unknown>, error: string) => ({ why, params: { leaseId }, body, status: 400, error });
const amount = (message: string) => JSON.stringify({ discountAmount: [message] });
const TYPE = JSON.stringify({ discountType: ["Discount type must be NONE, FIXED or PERCENTAGE"] });
const OVER = amount("A percentage discount cannot be more than 100");
const NO_TYPE = amount("A discount amount needs a discount type: FIXED or PERCENTAGE");
const NEGATIVE = amount("Discount cannot be negative");
const NO_PERCENTAGE = amount("Enter the discount percentage");
const NO_AMOUNT = amount("Enter the discount amount");
const NOT_A_NUMBER = amount("Discount must be a number");
const NO_MONTHS = amount("A fixed discount is spread over the months of the lease: enter the number of months or an end date");

const cases: SaveRouteCase[] = [
  create({ discountType: "PERCENTAGE", discountAmount: 100 }, { discount_type: "PERCENTAGE", discount_amount: 100 }, [0, 0, 0], [
    badNew("a type that does not exist", { discountType: "SPECIAL", discountAmount: 5 }, TYPE),
    badNew("more than 100 percent", { discountType: "PERCENTAGE", discountAmount: 100.5 }, OVER),
    badNew("a percentage of nothing", { discountType: "PERCENTAGE" }, NO_PERCENTAGE),
    badNew("a negative percentage", { discountType: "PERCENTAGE", discountAmount: -1 }, NEGATIVE),
    badNew("a fixed discount with no amount", { discountType: "FIXED" }, NO_AMOUNT),
    badNew("a negative fixed discount", { discountType: "FIXED", discountAmount: -1 }, NEGATIVE),
    badNew("an amount with NONE", { discountType: "NONE", discountAmount: 50 }, NO_TYPE),
    badNew("an amount with no type", { discountAmount: 50 }, NO_TYPE),
    badNew("an empty text as the amount", { discountType: "FIXED", discountAmount: "" }, NOT_A_NUMBER),
    badNew("a yes as the amount", { discountType: "PERCENTAGE", discountAmount: true }, NOT_A_NUMBER),
    badNew("a fixed discount with no months", { endDate: null, discountType: "FIXED", discountAmount: 20 }, NO_MONTHS),
  ]),
  create({ discountType: "FIXED", discountAmount: 20 }, { discount_type: "FIXED", discount_amount: 20 }, [293.34, 293.34, 293.32]),
  create({ discountType: "NONE" }, { discount_type: "NONE", discount_amount: null }, [300, 300, 300]),
  create({}, { discount_type: null, discount_amount: null }, [300, 300, 300]),
  edit(LEASE.fixed50, { discountType: "PERCENTAGE", discountAmount: 5 }, { discount_type: "PERCENTAGE", discount_amount: 5 }, {
    refuses: [
      badEdit("a type that does not exist", LEASE.fixed50, { discountType: "SPECIAL" }, TYPE),
      badEdit("150 made a percentage", LEASE.fixed150, { discountType: "PERCENTAGE", discountAmount: 150 }, OVER),
      badEdit("money made a percentage with no amount", LEASE.fixed50, { discountType: "PERCENTAGE" }, NO_PERCENTAGE),
      badEdit("a percentage made money with no amount", LEASE.percent10, { discountType: "FIXED" }, NO_AMOUNT),
      badEdit("an empty text as the amount", LEASE.fixed50, { discountAmount: "" }, NOT_A_NUMBER),
      badEdit("a yes as the amount", LEASE.fixed50, { discountAmount: true }, NOT_A_NUMBER),
      badEdit("the months of a fixed discount removed", LEASE.fixed50, { endDate: null }, NO_MONTHS),
      badEdit("150 on a percentage", LEASE.percent10, { discountAmount: 150 }, OVER),
      badEdit("a percentage emptied", LEASE.percent10, { discountAmount: null }, NO_PERCENTAGE),
      badEdit("an amount on a lease with no type", LEASE.plain, { discountAmount: 50 }, NO_TYPE),
      badEdit("an amount on a lease with NONE", LEASE.none, { discountAmount: 50 }, NO_TYPE),
      badEdit("a type with no amount", LEASE.plain, { discountType: "FIXED" }, NO_AMOUNT),
      badEdit("NONE with an amount", LEASE.fixed50, { discountType: "NONE", discountAmount: 50 }, NO_TYPE),
      badEdit("a negative amount", LEASE.fixed50, { discountAmount: -1 }, NEGATIVE),
    ],
  }),
  edit(LEASE.fixed50, { discountAmount: 500 }, { discount_type: "FIXED", discount_amount: 500 }),
  edit(LEASE.fixed50, { discountType: "NONE" }, { discount_type: "NONE", discount_amount: null }),
  edit(LEASE.percent10, { discountType: null }, { discount_type: null, discount_amount: null }),
  edit(LEASE.percent10, { notes: "Called" }, { notes: "Called", discount_type: "PERCENTAGE", discount_amount: 10 }),
];

proveSaveRoutes({
  name: "lease_discount",
  group: /^(POST \/api\/v1\/(admin|manager)\/units\/:unitId\/leases|PUT \/api\/v1\/(admin|manager)\/leases\/:leaseId)$/,
  mounts: {
    admin: { actor: ADMIN, strangers: [{ who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: "Lease not found" }] },
    manager: { actor: MANAGER, strangers: [{ who: FOREIGN_MANAGER, actor: D_MANAGER, status: 404, error: "Lease not found" }] },
  },
  seed,
  cases,
  also: [{ title: "the database refuses a wrong discount written past the application", run: databaseRefuses }],
  named: {},
});
