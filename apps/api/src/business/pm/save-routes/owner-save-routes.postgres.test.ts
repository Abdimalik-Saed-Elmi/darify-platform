/**
 * THE SAVE ROUTES OF OWNERS AND OF A BUILDING'S PERIOD IN PROPERTY MANAGEMENT STILL ON EXPRESS, ON A REAL POSTGRESQL.
 *
 * What each case proves, and how, is in src/test-support/pg-save-routes.ts. A case is written once and runs on every
 * mount that serves it. After the cases, `also` proves what takes more than one request: an Owner's money put in and
 * paid out, and the same request twice.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "node:path";
import { expect } from "vitest";
import type { OwnerLedgerType } from "@prisma/client";
import { isOwnerLedgerCredit } from "@/services/owner-ledger-rules";
import { hexId } from "@/test-support/pg-race";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { booked, changesOf, day, figures, proveSaveRoutes, said, type Actor, type Answer, type Changes, type SaveRouteApp, type SaveRouteCase } from "@/test-support/pg-save-routes";

const C = hexId(0xc0b); // Hamar Homes
const D = hexId(0xd0b); // another Company
const P = hexId(0xe0b); // a Company without Property Management
const person = (n: number, name: string, role: string, companyId: string): Actor => ({ id: hexId(0xa100 + n), name, role, companyId, email: `${name.toLowerCase()}@example.test` });
const ADMIN = person(1, "Ahmed", "ADMIN", C);
const MANAGER = person(2, "Hassan", "MANAGER", C); // of HODAN
const OTHER_MANAGER = person(3, "Yusuf", "MANAGER", C); // of BAKARA
const D_ADMIN = person(4, "Farah", "ADMIN", D);
const D_MANAGER = person(5, "Liban", "MANAGER", D);
const P_ADMIN = person(20, "Idil", "ADMIN", P);
const TENANT_USER = person(6, "Amina", "TENANT", C);
const NIMCO = person(7, "Nimco", "PROPERTY_OWNER", C); // a Unit in HODAN, 500 owed to her
const LUUL = person(8, "Luul", "PROPERTY_OWNER", C); // a Unit in BAKARA, 200 owed to her
const SAHRA = person(9, "Sahra", "PROPERTY_OWNER", C); // no Unit and no money
const D_OWNER = person(10, "Deeqa", "PROPERTY_OWNER", D);

const HODAN = hexId(0xb11);
const BAKARA = hexId(0xb12);
const WABERI = hexId(0xb13); // not in Property Management
const JAZEERA = hexId(0xb14); // in Property Management, nothing let
const D_BUILDING = hexId(0xb15);
const UNIT = { nimco: hexId(0x1101), luul: hexId(0x1102), w1: hexId(0x1103), w2: hexId(0x1104), j1: hexId(0x1105), j2: hexId(0x1106), j3: hexId(0x1107), foreign: hexId(0x1108) };
const LEASE = hexId(0x4101); // on w2
const BUILDING_OWNER = hexId(0x3101); // the Person who owns the Buildings
const D_BUILDING_OWNER = hexId(0x3102);
const CASH = { bank: hexId(0x8011), mobile: hexId(0x8012), foreign: hexId(0x8013) };
const METHOD = hexId(0x8021);
const TENANT_OF_W2 = hexId(0x3201);

async function seed(app: SaveRouteApp) {
  const add = (table: string, row: Record<string, unknown>) => app.insert(table, row);
  const at = { updated_at: day("2026-11-20") };
  // P does not hold Property Management: its Entitlement is suspended, so the admin mount's pm write gate refuses its saves.
  await add("company", { id: P, name: "Kaaraan Homes", email: `${P}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
  await add("company_settings", { id: P, company_id: P, ...at });
  await add("platform_entitlements", { id: P, company_id: P, capability: "pm", source: "plan", status: "suspended", starts_on: day("2026-01-01"), ...at });
  for (const [id, name] of [[C, "Hamar Homes"], [D, "Banadir Homes"]]) {
    await add("company", { id, name, email: `${id}@example.test`, timezone: "Africa/Mogadishu", currency: "USD", is_active: true, ...at });
    await add("company_settings", { id, company_id: id, ...at });
    await add("books_settings", { id, company_id: id, books_start_date: day("2026-01-01"), utility_supplier_version: 1, ...at });
    await add("platform_entitlements", { id, company_id: id, capability: "pm", source: "plan", status: "active", starts_on: day("2026-01-01"), ...at });
  }
  // Each login has its own day of creation: the list of Owners is in that order.
  for (const [i, u] of [ADMIN, MANAGER, OTHER_MANAGER, D_ADMIN, D_MANAGER, P_ADMIN, TENANT_USER, NIMCO, LUUL, SAHRA, D_OWNER].entries()) {
    await add("user", { created_at: day(`2026-10-${String(i + 1).padStart(2, "0")}`), id: u.id, company_id: u.companyId, email: u.email, name: u.name, role: u.role, is_active: true, phone: u.role === "PROPERTY_OWNER" ? "+252615550102" : null, ...at });
    if (u.role === "PROPERTY_OWNER") await add("core_persons", { id: u.id, company_id: u.companyId, user_id: u.id, kind: "INDIVIDUAL", origin: "RECORDED", name: u.name, phone: "+252615550102", ...at });
  }
  for (const [id, company_id, name] of [[BUILDING_OWNER, C, "Hodan Yusuf"], [D_BUILDING_OWNER, D, "Ilhan Warsame"]]) await add("core_persons", { id, company_id, kind: "INDIVIDUAL", origin: "RECORDED", name, ...at });
  for (const [id, company_id, name, manager] of [[HODAN, C, "Hodan Towers", MANAGER], [BAKARA, C, "Bakara Plaza", OTHER_MANAGER], [WABERI, C, "Waberi Court", MANAGER], [JAZEERA, C, "Jazeera House", MANAGER], [D_BUILDING, D, "Lido House", D_MANAGER]] as const) {
    await add("building", { id, company_id, name, ...at });
    await add("staff_assignment", { id, company_id, user_id: manager.id, building_id: id, role: "MANAGER", is_active: true, ...at });
  }
  const units = [[UNIT.nimco, HODAN, C, "H1"], [UNIT.luul, BAKARA, C, "B1"], [UNIT.w1, WABERI, C, "W1"], [UNIT.w2, WABERI, C, "W2"], [UNIT.j1, JAZEERA, C, "J1"], [UNIT.j2, JAZEERA, C, "J2"], [UNIT.j3, JAZEERA, C, "J3"], [UNIT.foreign, D_BUILDING, D, "L1"]] as const;
  for (const [id, building_id, company_id, unit_number] of units) {
    await add("unit", { id, company_id, building_id, unit_number, floor_number: 1, status: "AVAILABLE", ...at });
    await add("pm_rental_profiles", { id, unit_id: id, company_id, status: "AVAILABLE", service_charge_override: id === UNIT.nimco ? 30 : null, ...at });
    await add("pm_unit_letting_guards", { id, company_id });
  }
  // W2 is let: a tick of WABERI must name it.
  await add("core_persons", { id: TENANT_OF_W2, company_id: C, kind: "INDIVIDUAL", origin: "RECORDED", name: "Tenant of W2", phone: "+252615550101", ...at });
  await add("tenant", { id: TENANT_OF_W2, company_id: C, person_id: TENANT_OF_W2, display_name: "Tenant of W2", contact_phone: "+252615550101", is_active: true, ...at });
  await add("lease", { id: LEASE, company_id: C, unit_id: UNIT.w2, status: "ACTIVE", start_date: day("2026-03-01"), end_date: day("2027-02-28"), rent_amount: 300, billing_period_months: 1, currency: "USD", ...at });
  await add("lease_tenant", { id: LEASE, company_id: C, lease_id: LEASE, tenant_id: TENANT_OF_W2, role: "PRIMARY", ...at });
  for (const [owner, unit, company_id] of [[NIMCO, UNIT.nimco, C], [LUUL, UNIT.luul, C], [D_OWNER, UNIT.foreign, D]] as const) {
    await add("ownership", { id: unit, company_id, unit_id: unit, owner_id: owner.id, person_id: owner.id, start_date: day("2025-01-01"), is_active: true, occupancy_type: "RENTAL", ...at });
    await add("pm_management_mandates", { id: unit, company_id, unit_id: unit, ownership_id: unit, representative_owner_user_id: owner.id, representative_person_id: owner.id, start_date: day("2025-01-01"), is_active: true, ...at });
    await add("unit_fee_settings", { id: unit, company_id, unit_id: unit, mandate_id: unit, service_fee_type: "PERCENTAGE", service_fee_value: 10, ...at });
  }
  await add("account", { id: CASH.bank, company_id: C, name: "Main bank", type: "BANK", balance: 0, ...at });
  await add("account", { id: CASH.mobile, company_id: C, name: "EVC wallet", type: "MOBILE_MONEY", balance: 0, ...at });
  await add("account", { id: CASH.foreign, company_id: D, name: "Other bank", type: "BANK", balance: 0, ...at });
  await add("payment_method", { id: METHOD, company_id: C, name: "Bank transfer", ...at });

  const prisma = (await import("@/lib/prisma")).default;
  const { ensureChartOfAccounts } = await import("@/services/books/books.service");
  for (const company of [C, D]) await ensureChartOfAccounts(prisma, company);
  // What the Owners have put in: it is what the Company owes them, and what the bank holds.
  const { withCashAndBankTransaction } = await import("@/services/financial/cash-and-bank-posting.service");
  const { recordOwnerTopUp } = await import("@/services/financial/owner-money.service");
  for (const [owner, accountId, amount] of [[NIMCO, CASH.bank, 500], [LUUL, CASH.bank, 200], [D_OWNER, CASH.foreign, 100]] as const) {
    await withCashAndBankTransaction((tx) => recordOwnerTopUp(tx, { companyId: owner.companyId!, ownerId: owner.id, ownerName: owner.name, accountId, amount, note: "Put in", recordedById: ADMIN.id, now: day("2026-11-02") }));
  }

  // HODAN, BAKARA and JAZEERA (J1 and J2) are in Property Management from the start of the year.
  const { attachPmBuilding } = await import("@/business/pm/building-attachment.service");
  const actor = (a: Actor) => ({ userId: a.id, role: a.role, companyId: a.companyId!, name: a.name });
  for (const [buildingId, unitIds, by, owner] of [[HODAN, [UNIT.nimco], ADMIN, BUILDING_OWNER], [BAKARA, [UNIT.luul], ADMIN, BUILDING_OWNER], [JAZEERA, [UNIT.j1, UNIT.j2], ADMIN, BUILDING_OWNER], [D_BUILDING, [UNIT.foreign], D_ADMIN, D_BUILDING_OWNER]] as const) {
    await prisma.$transaction((tx) => attachPmBuilding(tx, { companyId: by.companyId!, buildingId, effectiveFrom: day("2026-01-01"), unitIds, byUserId: by.id, owner: { ownerPersonId: owner, actor: actor(by) } }), { timeout: 30_000 });
  }
}

// ------------------------------------------------------------------ the requests

const NO_PM = "the admin of a Company whose Property Management is suspended";
/** The pm write gate's own answer (src/platform/access/pm-write-gate.ts), on the admin mount; the manager mount has no gate. */
const NO_PM_ADMIN = { who: NO_PM, actor: P_ADMIN, status: 403, error: "This needs the Property Management module." };
const FOREIGN_ADMIN = "another Company's admin";
const FOREIGN_MANAGER = "another Company's manager";
const OTHER_BUILDING = "a manager of another Building";
const foreignSays = (error: string, status = 404) => ({ [FOREIGN_ADMIN]: [status, error], [FOREIGN_MANAGER]: [status, error] }) as Record<string, [number, string]>;
/** The same on /owners, which has no pm gate: the Company without Property Management is told what any other Company is. */
const ownersSay = (error: string) => ({ ...foreignSays(error), [NO_PM]: [404, error] as [number, string] });
/** The request names no record: each Company's staff make one of their own with it. */
const OWN_RECORD = { [NO_PM]: null, [FOREIGN_ADMIN]: null, [FOREIGN_MANAGER]: null, [OTHER_BUILDING]: null };

const NEW_OWNER = { name: " Hibo Ahmed ", email: " Hibo@Example.Test ", password: "a-long-password", phone: "+252615550109" };
const TOP_UP = { amount: 120.25, accountId: CASH.bank, note: "For the roof" };
const PAYOUT = { amount: 150.5, accountId: CASH.bank, note: "November rent" };
const ATTACH = { effectiveFrom: "2026-12-01", unitIds: [UNIT.w1, UNIT.w2], ownerPersonId: BUILDING_OWNER };

/** An Owner's money moved: the Owner Ledger row, the Cash & Bank movement and the Journal Entry. */
const ownerMoney = (route: string, type: "OWNER_TOP_UP" | "OWNER_PAYOUT"): SaveRouteCase => {
  const [body, inward] = type === "OWNER_TOP_UP" ? [TOP_UP, true] : [PAYOUT, false];
  const moved = inward ? body.amount : -body.amount;
  return {
    route,
    mounts: ["admin"],
    params: { ownerId: NIMCO.id },
    body,
    status: 201,
    money: true,
    audit: { action: "CREATE", entity_type: "OWNER_LEDGER" },
    writes: { owner_ledger_transaction: "+1", account: "~1", account_transaction: "+1", journal_entry: "+1", journal_line: "+2" },
    strangers: ownersSay("Owner not found"),
    async saved({ changes, app, actor }) {
      const [row] = changes.owner_ledger_transaction.added;
      expect(row).toMatchObject({ company_id: C, owner_id: NIMCO.id, type, amount: body.amount, running_balance: 500 + moved, note: body.note, reference_type: type, recorded_by_id: actor!.id, is_deleted: false });
      expect(changes.account.changed[0].after).toMatchObject({ id: CASH.bank, balance: 700 + moved });
      expect(changes.account_transaction.added[0]).toMatchObject({ account_id: CASH.bank, type: inward ? "CREDIT" : "DEBIT", amount: body.amount, reference_id: row.id, balance_after: 700 + moved });
      expect(changes.journal_entry.added[0]).toMatchObject({ company_id: C, source_type: type, source_id: row.id, total_amount: body.amount });
      expect(await booked(app, changes)).toEqual({ [type]: [`Cash & Bank ${moved}`, `OWNER_FUNDS_PAYABLE ${-moved}`] });
      expect(changes.journal_line.added.find((l) => cents(l.credit) + cents(l.debit) && l.owner_id)).toMatchObject({ owner_id: NIMCO.id });
    },
    refuses: [
      { why: "an amount of nothing", body: { ...body, amount: 0 }, status: 400, error: '{"amount":["Amount must be positive"]}' },
      { why: "a negative amount", body: { ...body, amount: -5 }, status: 400, error: '{"amount":["Amount must be positive"]}' },
      { why: "words for an amount", body: { ...body, amount: "a lot" }, status: 400, error: /^\{"amount":/ },
      { why: "no account", body: { ...body, accountId: undefined }, status: 400, error: /^\{"accountId":/ },
      { why: "another Company's account", body: { ...body, accountId: CASH.foreign }, status: 400, error: /Cash & Bank Account/ },
      { why: "another Company's Owner", params: { ownerId: D_OWNER.id }, status: 404, error: "Owner not found" },
      { why: "a login that is not an Owner", params: { ownerId: TENANT_USER.id }, status: 404, error: "Owner not found" },
      ...(inward
        ? []
        : [
            { why: "more than is owed to the Owner", body: { ...body, amount: 500.01 }, status: 400, error: "Insufficient balance. Current balance is $500.00" },
            { why: "an Owner owed nothing", params: { ownerId: SAHRA.id }, status: 400, error: "Insufficient balance. Current balance is $0.00" },
            { why: "more than the account holds", body: { ...body, accountId: CASH.mobile }, status: 400, error: /EVC wallet/ },
          ]),
    ],
  };
};
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);

/** A route for administrators, asked on the manager mount: refused 403, and no table changes. */
const adminOnly = (route: string, owner: Actor, body: Record<string, unknown> | undefined, error: string): SaveRouteCase => {
  const refused: [number, string] = [403, error];
  return {
    route,
    mounts: ["manager"],
    params: { ownerId: owner.id },
    body,
    status: 403,
    audit: [],
    writes: {},
    strangers: { [FOREIGN_MANAGER]: refused, [OTHER_BUILDING]: refused },
    saved({ answer }) {
      expect(said(answer)).toBe(error);
    },
    refuses: [
      { why: "an Owner of another Building", params: { ownerId: LUUL.id }, status: 403, error },
      { why: "an Owner with no Unit", params: { ownerId: SAHRA.id }, status: 403, error },
      { why: "another Company's Owner", params: { ownerId: D_OWNER.id }, status: 403, error },
    ],
  };
};

const cases: SaveRouteCase[] = [
  {
    route: "POST /owners",
    body: NEW_OWNER,
    status: 201,
    audit: { action: "CREATE", entity_type: "USER" },
    writes: { user: "+1", core_persons: "+1" },
    strangers: OWN_RECORD,
    saved({ changes, answer }) {
      const [user] = changes.user.added;
      expect(user).toMatchObject({ id: answer.body?.data.id, company_id: C, name: "Hibo Ahmed", email: "hibo@example.test", role: "PROPERTY_OWNER", phone: "+252615550109", is_active: true, is_deleted: false });
      expect(String(user.password)).not.toContain(NEW_OWNER.password);
      expect(answer.text).not.toContain(String(user.password));
      expect(changes.core_persons.added[0]).toMatchObject({ company_id: C, user_id: user.id, name: "Hibo Ahmed" });
    },
    refuses: [
      { why: "no name", body: { ...NEW_OWNER, name: " " }, status: 400, error: '{"name":["Name is required"]}' },
      { why: "an address that is not one", body: { ...NEW_OWNER, email: "hibo" }, status: 400, error: '{"email":["Valid email is required"]}' },
      { why: "a short password", body: { ...NEW_OWNER, password: "short" }, status: 400, error: '{"password":["Password must be at least 10 characters"]}' },
      { why: "an address in use", body: { ...NEW_OWNER, email: " NIMCO@example.test" }, status: 400, error: "Email already registered" },
      { why: "an address in use in another Company", body: { ...NEW_OWNER, email: D_OWNER.email }, status: 400, error: "Email already registered" },
    ],
  },
  {
    route: "PUT /owners/:ownerId",
    params: { ownerId: NIMCO.id },
    body: { name: "Nimco Ali", phone: "+252615550111" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "USER", entity_id: NIMCO.id },
    writes: { user: "~1", core_persons: "~1" },
    strangers: { ...ownersSay("Owner not found"), [OTHER_BUILDING]: [403, "Building not in your assignments"] },
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: NIMCO.id, name: "Nimco Ali", phone: "+252615550111", email: NIMCO.email, is_active: true });
      expect(changes.core_persons.changed[0].after).toMatchObject({ id: NIMCO.id, name: "Nimco Ali", phone: "+252615550111" });
    },
    refuses: [
      { why: "an empty name", body: { name: "" }, status: 400, error: /^\{"name":/ },
      { why: "another Company's Owner", params: { ownerId: D_OWNER.id }, status: 404, error: "Owner not found" },
      { why: "a login that is not an Owner", params: { ownerId: TENANT_USER.id }, status: 404, error: "Owner not found" },
    ],
  },
  {
    route: "DELETE /owners/:ownerId",
    mounts: ["admin"],
    params: { ownerId: SAHRA.id },
    status: 200,
    audit: { action: "DELETE", entity_type: "USER", entity_id: SAHRA.id },
    writes: { user: "~1" },
    strangers: ownersSay("Owner not found"),
    saved({ changes }) {
      expect(changes.user.changed[0].after).toMatchObject({ id: SAHRA.id, is_deleted: true });
    },
    refuses: [
      { why: "an Owner of a Unit", params: { ownerId: NIMCO.id }, status: 400, error: "Cannot delete owner while ownership records exist. Remove or delete ownerships first." },
      { why: "another Company's Owner", params: { ownerId: D_OWNER.id }, status: 404, error: "Owner not found" },
      { why: "a login that is not an Owner", params: { ownerId: TENANT_USER.id }, status: 404, error: "Owner not found" },
    ],
  },
  ownerMoney("POST /owners/:ownerId/top-up", "OWNER_TOP_UP"),
  ownerMoney("POST /owners/:ownerId/deposit", "OWNER_TOP_UP"),
  ownerMoney("POST /owners/:ownerId/payout", "OWNER_PAYOUT"),
  ownerMoney("POST /owners/:ownerId/withdraw", "OWNER_PAYOUT"),
  // Owner Payouts, Owner Top-ups and deleting an Owner are for administrators: on the manager mount, a 403 for every
  // manager and every Owner, and nothing written.
  adminOnly("DELETE /owners/:ownerId", SAHRA, undefined, "Only an admin can delete an owner"),
  adminOnly("POST /owners/:ownerId/top-up", NIMCO, TOP_UP, "Only an admin can record an owner top-up"),
  adminOnly("POST /owners/:ownerId/deposit", NIMCO, TOP_UP, "Only an admin can record an owner top-up"),
  adminOnly("POST /owners/:ownerId/payout", NIMCO, PAYOUT, "Only an admin can record an owner payout"),
  adminOnly("POST /owners/:ownerId/withdraw", NIMCO, PAYOUT, "Only an admin can record an owner payout"),
  {
    route: "PUT /owners/:ownerId/units/:unitId/service-charge",
    params: { ownerId: NIMCO.id, unitId: UNIT.nimco },
    body: { serviceChargeOverride: 42.5 },
    status: 200,
    audit: { action: "UPDATE", entity_type: "UNIT", entity_id: UNIT.nimco },
    writes: { pm_rental_profiles: "~1", unit: "~1" },
    strangers: { ...ownersSay("Owner not found"), [OTHER_BUILDING]: [403, "Building not in your assignments"] },
    saved({ changes, answer }) {
      expect(changes.pm_rental_profiles.changed[0].after).toMatchObject({ unit_id: UNIT.nimco, service_charge_override: 42.5 });
      expect(answer.body?.data).toMatchObject({ unitId: UNIT.nimco, override: 42.5 });
    },
    refuses: [
      { why: "a negative charge", body: { serviceChargeOverride: -1 }, status: 400, error: '{"serviceChargeOverride":["Must be 0 or more"]}' },
      { why: "another Owner's Unit", params: { ownerId: NIMCO.id, unitId: UNIT.luul }, status: 404, error: "This owner does not own that unit" },
      { why: "another Company's Unit", params: { ownerId: NIMCO.id, unitId: UNIT.foreign }, status: 404, error: "This owner does not own that unit" },
      { why: "another Company's Owner", params: { ownerId: D_OWNER.id, unitId: UNIT.foreign }, status: 404, error: "Owner not found" },
      { why: "an Owner of another Building", params: { ownerId: LUUL.id, unitId: UNIT.luul }, status: 403, error: "Building not in your assignments", mounts: ["manager"] },
    ],
  },
  // ------------------------------------------------------------------ a Building's period in Property Management
  {
    route: "POST /pm/buildings/:buildingId/attachment",
    mounts: ["admin"],
    params: { buildingId: WABERI },
    body: ATTACH,
    status: 201,
    audit: { action: "CREATE", entity_type: "PM_BUILDING_ATTACHMENT" },
    writes: { pm_building_attachments: "+1", pm_building_owners: "+1", pm_rental_units: "+2", core_unit_events: "+2" },
    strangers: foreignSays("Building not found"), // and the gate, for the Company without Property Management
    saved({ changes, actor }) {
      expect(changes.pm_building_attachments.added[0]).toMatchObject({ company_id: C, building_id: WABERI, effective_from: "2026-12-01T00:00:00", effective_to: null, attached_by_user_id: actor!.id, owner_origin: "RECORDED" });
      expect(changes.pm_building_owners.added[0]).toMatchObject({ company_id: C, building_id: WABERI, owner_person_id: BUILDING_OWNER, effective_from: "2026-12-01T00:00:00", effective_to: null });
      expect(changes.pm_rental_units.added.map((r) => [r.unit_id, r.effective_from, r.effective_to]).sort()).toEqual([[UNIT.w1, "2026-12-01T00:00:00", null], [UNIT.w2, "2026-12-01T00:00:00", null]]);
    },
    refuses: [
      { why: "no start date", body: { ...ATTACH, effectiveFrom: undefined }, status: 400, error: /^\{"effectiveFrom":/ },
      { why: "a day that does not exist", body: { ...ATTACH, effectiveFrom: "2026-02-30" }, status: 400, error: '{"effectiveFrom":["The start date must be a real date, as YYYY-MM-DD"]}' },
      { why: "no Unit", body: { ...ATTACH, unitIds: [] }, status: 400, error: '{"unitIds":["Choose at least one unit to bring into Property Management"]}' },
      { why: "no owner", body: { ...ATTACH, ownerPersonId: undefined }, status: 409, error: /^Name this building's owner\. / },
      { why: "a let Unit left out", body: { ...ATTACH, unitIds: [UNIT.w1] }, status: 409, error: /^Unit W2 has .*A unit that is let or reserved cannot be left out of Property Management/ },
      { why: "a Unit of another Building", body: { ...ATTACH, unitIds: [UNIT.w1, UNIT.w2, UNIT.j3] }, status: 409, error: /^Unit J3 is not in this building/ },
      { why: "another Company's Unit", body: { ...ATTACH, unitIds: [UNIT.w1, UNIT.w2, UNIT.foreign] }, status: 409, error: /is not in this building/ },
      { why: "another Company's Person as owner", body: { ...ATTACH, ownerPersonId: D_BUILDING_OWNER }, status: 409, error: "That owner is not on this company's records. Search for them by name, phone or ID, or add them here." },
      { why: "a Building in Property Management already", params: { buildingId: JAZEERA }, body: { ...ATTACH, unitIds: [UNIT.j1, UNIT.j2, UNIT.j3] }, status: 409, error: /already/ },
      { why: "another Company's Building", params: { buildingId: D_BUILDING }, status: 404, error: "Building not found" },
    ],
  },
  {
    route: "POST /pm/buildings/:buildingId/attachment/units",
    mounts: ["admin"],
    params: { buildingId: JAZEERA },
    body: { effectiveFrom: "2026-12-01", attach: [UNIT.j3], detach: [UNIT.j2] },
    status: 200,
    audit: { action: "UPDATE", entity_type: "PM_BUILDING_ATTACHMENT" },
    writes: { pm_rental_units: "+1 ~1", core_unit_events: "+2" },
    strangers: foreignSays("Building not found"), // and the gate, for the Company without Property Management
    saved({ changes }) {
      expect(changes.pm_rental_units.added[0]).toMatchObject({ unit_id: UNIT.j3, effective_from: "2026-12-01T00:00:00", effective_to: null });
      expect(changes.pm_rental_units.changed[0].after).toMatchObject({ unit_id: UNIT.j2, effective_from: "2026-01-01T00:00:00", effective_to: "2026-12-01T00:00:00" });
    },
    refuses: [
      { why: "no Unit", body: { effectiveFrom: "2026-12-01" }, status: 400, error: '{"attach":["Name at least one unit to add or to take out"]}' },
      { why: "one Unit both ways", body: { effectiveFrom: "2026-12-01", attach: [UNIT.j3], detach: [UNIT.j3] }, status: 400, error: '{"detach":["A unit cannot be added and taken out in the same change"]}' },
      { why: "a day before the period", body: { effectiveFrom: "2025-12-01", attach: [UNIT.j3] }, status: 409, error: "A unit change cannot be dated before the building's period in Property Management began." },
      { why: "a Building not in Property Management", params: { buildingId: WABERI }, body: { effectiveFrom: "2026-12-01", attach: [UNIT.w1] }, status: 409, error: "This building is not in Property Management." },
      { why: "a Unit with money owed to its Owner", params: { buildingId: HODAN }, body: { effectiveFrom: "2026-12-01", detach: [UNIT.nimco] }, status: 409, error: /^Unit H1 has .*Settle that before taking the unit out of Property Management/ },
      { why: "a Unit of another Building", body: { effectiveFrom: "2026-12-01", attach: [UNIT.w1] }, status: 409, error: /^Unit W1 is not in this building/ },
      { why: "another Company's Building", params: { buildingId: D_BUILDING }, status: 404, error: "Building not found" },
    ],
  },
  {
    route: "POST /pm/buildings/:buildingId/attachment/end",
    mounts: ["admin"],
    params: { buildingId: JAZEERA },
    body: { effectiveTo: "2026-12-05" },
    status: 200,
    audit: { action: "UPDATE", entity_type: "PM_BUILDING_ATTACHMENT" },
    writes: { pm_building_attachments: "~1", pm_building_owners: "~1", pm_rental_units: "~2", core_unit_events: "+2" },
    strangers: foreignSays("Building not found"), // and the gate, for the Company without Property Management
    saved({ changes }) {
      expect(changes.pm_building_attachments.changed[0].after).toMatchObject({ building_id: JAZEERA, effective_to: "2026-12-05T00:00:00" });
      expect(changes.pm_building_owners.changed[0].after).toMatchObject({ building_id: JAZEERA, effective_to: "2026-12-05T00:00:00" });
      expect(changes.pm_rental_units.changed.map((c) => [c.after.unit_id, c.after.effective_to]).sort()).toEqual([[UNIT.j1, "2026-12-05T00:00:00"], [UNIT.j2, "2026-12-05T00:00:00"]]);
    },
    refuses: [
      { why: "no date", body: {}, status: 400, error: /^\{"effectiveTo":/ },
      { why: "a day before the period", body: { effectiveTo: "2025-12-01" }, status: 409, error: "A period in Property Management cannot end before it began." },
      { why: "a Building not in Property Management", params: { buildingId: WABERI }, status: 409, error: /not in Property Management/ },
      { why: "a Building with money owed to an Owner", params: { buildingId: HODAN }, status: 409, error: /^This building cannot leave Property Management yet: Unit H1 has / },
      { why: "another Company's Building", params: { buildingId: D_BUILDING }, status: 404, error: "Building not found" },
    ],
  },
  {
    route: "POST /pm/buildings/:buildingId/attachment/start",
    mounts: ["admin"],
    params: { buildingId: JAZEERA },
    body: { effectiveFrom: "2025-12-01", reason: "The contract was signed in December" },
    status: 200,
    audit: { action: "CORRECTION", entity_type: "PM_BUILDING_ATTACHMENT", user_id: ADMIN.id },
    writes: { pm_building_attachments: "~1", pm_rental_units: "~2", core_unit_events: "+4" },
    strangers: foreignSays("Building not found"), // and the gate, for the Company without Property Management
    saved({ changes }) {
      expect(changes.pm_building_attachments.changed[0].after).toMatchObject({ building_id: JAZEERA, effective_from: "2025-12-01T00:00:00", effective_to: null });
      expect(changes.pm_rental_units.changed.map((c) => [c.after.unit_id, c.after.effective_from]).sort()).toEqual([[UNIT.j1, "2025-12-01T00:00:00"], [UNIT.j2, "2025-12-01T00:00:00"]]);
    },
    refuses: [
      { why: "no reason", body: { effectiveFrom: "2025-12-01", reason: " " }, status: 400, error: '{"reason":["Give the reason for changing the start date"]}' },
      { why: "the day it starts already", body: { effectiveFrom: "2026-01-01", reason: "Typed again" }, status: 409, error: "This building's period in Property Management already starts on 2026-01-01. Nothing was changed." },
      { why: "a Building not in Property Management", params: { buildingId: WABERI }, status: 409, error: /not in Property Management/ },
      { why: "another Company's Building", params: { buildingId: D_BUILDING }, status: 404, error: "Building not found" },
    ],
  },
];

// ------------------------------------------------------------------ more than one request

type Send = (app: SaveRouteApp) => Promise<Answer>;
const sender = (actor: Actor, method: string, to: string, body: unknown = {}): Send => (app) => app.request(actor, method, `/${actor.role.toLowerCase()}${to}`, body);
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
const balanceOf = (s: Awaited<ReturnType<SaveRouteApp["rows"]>>, owner: Actor) => figures(s)[`Owner ${owner.id}`] ?? 0;

/**
 * An Owner's live Owner Ledger rows in the order the balance is read (created, then id): each row's running balance must be
 * the sum of the entries up to it. `sum` is that sum in cents, `last` the last row's running balance in cents.
 */
const ledgerOf = (s: Awaited<ReturnType<SaveRouteApp["rows"]>>, owner: Actor) => {
  const rows = (s.owner_ledger_transaction ?? []).filter((o) => o.owner_id === owner.id && !o.is_deleted).sort((a, b) => (`${a.created_at} ${a.id}` < `${b.created_at} ${b.id}` ? -1 : 1));
  let sum = 0;
  const drift: Array<[unknown, number, number]> = [];
  for (const o of rows) {
    sum += (isOwnerLedgerCredit(o.type as OwnerLedgerType) ? 1 : -1) * Math.round(Number(o.amount) * 100);
    if (Math.round(Number(o.running_balance) * 100) !== sum) drift.push([o.type, Math.round(Number(o.running_balance) * 100), sum]);
  }
  return { sum, last: rows.length ? Math.round(Number(rows[rows.length - 1].running_balance) * 100) : 0, drift };
};

/**
 * Rent paid on Nimco's Unit with no Invoice, booked as the payment routes book it: the Payment, its cash and the Owner's credit
 * (less the Service Fee) in one money transaction. Called through the service, which is where the Owner Ledger is written.
 */
const rentPaid = (id: string, amount: number, accountId: string) => async (): Promise<Answer> => {
  const { withCashAndBankTransaction, postCashAndBank } = await import("@/services/financial/cash-and-bank-posting.service");
  const { recordPaymentInBooks } = await import("@/services/financial/rent-postings.service");
  try {
    await withCashAndBankTransaction(async (tx) => {
      const payment = await tx.financialPayment.create({
        data: { id, companyId: C, tenantId: TENANT_OF_W2, unitId: UNIT.nimco, amount, billedAmount: amount, allocatedRent: amount, receiptNumber: `R-${id.slice(-4)}`, paymentMonth: "2026-12", paidAt: day("2026-12-05"), accountId, paymentMethodId: METHOD },
      });
      await postCashAndBank(tx, { companyId: C, entries: [{ accountId, type: "CREDIT", amount }], referenceType: "PAYMENT", referenceId: id });
      await recordPaymentInBooks(tx, { companyId: C, payment, allocation: { RENT: amount, SECURITY_DEPOSIT: 0, WATER: 0, ELECTRICITY: 0, WASTE: 0 }, recordedById: ADMIN.id });
    });
    return { status: 201, text: "", body: null };
  } catch (err) {
    return { status: 500, text: String(err), body: null };
  }
};

const also = [
  {
    title: "an Owner's money put in and paid out again: every figure of money is back where it was",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      await ok(sender(ADMIN, "POST", `/owners/${SAHRA.id}/top-up`, { amount: 80.75, accountId: CASH.mobile })(app), 201);
      expect(balanceOf(await app.rows(), SAHRA)).toBe(8075);
      await ok(sender(ADMIN, "POST", `/owners/${SAHRA.id}/payout`, { amount: 80.75, accountId: CASH.mobile })(app), 201);
      const after = await app.rows();
      expect(figures(after)).toEqual(figures(before));
      expect(after.owner_ledger_transaction.filter((o) => o.owner_id === SAHRA.id).map((o) => [o.type, o.amount, o.running_balance]).sort()).toEqual([["OWNER_PAYOUT", 80.75, 0], ["OWNER_TOP_UP", 80.75, 80.75]]);
    },
  },
  {
    title: "an Owner paid out all that is owed: the next payout is refused, and the balance is nothing",
    async run(app: SaveRouteApp) {
      await ok(sender(ADMIN, "POST", `/owners/${NIMCO.id}/payout`, { amount: 500, accountId: CASH.bank })(app), 201);
      const before = await app.rows();
      const second = await ok(sender(ADMIN, "POST", `/owners/${NIMCO.id}/payout`, { amount: 0.01, accountId: CASH.bank })(app), 400);
      expect(said(second)).toBe("Insufficient balance. Current balance is $0.00");
      expect(changesOf(before, await app.rows())).toEqual({});
      expect(balanceOf(before, NIMCO)).toBe(0);
    },
  },
  {
    title: "the same top-up twice, one after the other: two rows, each with its own running balance",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        for (let i = 0; i < 2; i++) await ok(sender(ADMIN, "POST", `/owners/${NIMCO.id}/top-up`, TOP_UP)(app), 201);
      });
      expect(changes.owner_ledger_transaction.added.map((o) => o.running_balance).sort()).toEqual([620.25, 740.5]);
      expect(changes.account.changed[0].after).toMatchObject({ id: CASH.bank, balance: 940.5 });
    },
  },
  {
    title: "the same top-up twice at once: two rows, each with its own running balance",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("owner_ledger_transaction", [0, 1].map(() => () => sender(ADMIN, "POST", `/owners/${NIMCO.id}/top-up`, { amount: 50, accountId: CASH.bank })(app)));
        expect([race.waited, ...race.answers.map((a) => a.status)]).toEqual([2, 201, 201]);
      });
      expect(changes.owner_ledger_transaction.added.map((o) => o.running_balance).sort()).toEqual([550, 600]);
      expect(changes.account.changed[0].after).toMatchObject({ id: CASH.bank, balance: 800 });
    },
  },
  {
    title: "two payouts one after the other, together more than is owed: the second is refused",
    async run(app: SaveRouteApp) {
      const pay = sender(ADMIN, "POST", `/owners/${NIMCO.id}/payout`, { amount: 300, accountId: CASH.bank });
      const changes = await changesOfRun(app, async () => {
        await ok(pay(app), 201);
        expect(said(await ok(pay(app), 400))).toBe("Insufficient balance. Current balance is $200.00");
      });
      expect(changes.owner_ledger_transaction.added.map((o) => [o.amount, o.running_balance])).toEqual([[300, 200]]);
    },
  },
  {
    title: "two payouts at once, together more than is owed: one is paid, the other is refused, and the balance stays above nothing",
    async run(app: SaveRouteApp) {
      const pay = sender(ADMIN, "POST", `/owners/${NIMCO.id}/payout`, { amount: 300, accountId: CASH.bank });
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("owner_ledger_transaction", [() => pay(app), () => pay(app)]);
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 201, 409]);
        expect(said(race.answers.find((a) => a.status === 409)!)).toBe("Insufficient balance. Current balance is $200.00");
      });
      expect(changes.owner_ledger_transaction.added.map((o) => [o.type, o.amount, o.running_balance])).toEqual([["OWNER_PAYOUT", 300, 200]]);
      expect(changes.account_transaction.added.map((m) => [m.type, m.amount])).toEqual([["DEBIT", 300]]);
      expect(changes.account.changed[0].after).toMatchObject({ id: CASH.bank, balance: 400 });
    },
  },
  {
    title: "a payout and rent on the Owner's Unit at once: the running balance is the sum of the entries, and the last entry's balance is the Owner's",
    async run(app: SaveRouteApp) {
      const pay = sender(ADMIN, "POST", `/owners/${NIMCO.id}/payout`, { amount: 300, accountId: CASH.bank });
      let race = { waited: 0, answers: [] as Answer[] };
      const changes = await changesOfRun(app, async () => {
        race = await app.atOnce("owner_ledger_transaction", [() => pay(app), rentPaid(hexId(0x7201), 100, CASH.mobile)]);
      });
      expect(race.answers.map((a) => [a.status, a.status === 201 ? "" : said(a)])).toEqual([[201, ""], [201, ""]]);
      expect(changes.owner_ledger_transaction.added.map((o) => [o.type, o.amount]).sort()).toEqual([["OWNER_PAYOUT", 300], ["RENT_INCOME", 100], ["SERVICE_FEE", 10]]);
      const after = await app.rows();
      // 500 put in, 300 paid out, 100 of rent less its 10 fee.
      expect(ledgerOf(after, NIMCO)).toEqual({ sum: 29000, last: 29000, drift: [] });
      expect(balanceOf(after, NIMCO)).toBe(29000);
      expect(race.waited).toBe(2);
    },
  },
  {
    title: "two credits to one Owner at once, into two Cash & Bank Accounts: the running balance is the sum of the entries",
    async run(app: SaveRouteApp) {
      let race = { waited: 0, answers: [] as Answer[] };
      const changes = await changesOfRun(app, async () => {
        race = await app.atOnce("owner_ledger_transaction", [
          () => sender(ADMIN, "POST", `/owners/${NIMCO.id}/top-up`, { amount: 50, accountId: CASH.bank })(app),
          () => sender(ADMIN, "POST", `/owners/${NIMCO.id}/top-up`, { amount: 70, accountId: CASH.mobile })(app),
        ]);
      });
      expect(race.answers.map((a) => a.status)).toEqual([201, 201]);
      // Whichever is first, the second is written on top of it: 50 then 70, or 70 then 50.
      const rows = changes.owner_ledger_transaction.added.map((o) => [o.amount, o.running_balance]).sort((a, b) => Number(a[0]) - Number(b[0]));
      expect([JSON.stringify([[50, 550], [70, 620]]), JSON.stringify([[50, 620], [70, 570]])]).toContain(JSON.stringify(rows));
      const after = await app.rows();
      expect(ledgerOf(after, NIMCO)).toEqual({ sum: 62000, last: 62000, drift: [] });
      expect(race.waited).toBe(2);
    },
  },
  {
    title: "an Owner deleted while a top-up is recorded for her: she is never deleted holding money",
    async run(app: SaveRouteApp) {
      let race = { waited: 0, answers: [] as Answer[] };
      await changesOfRun(app, async () => {
        race = await app.atOnce("user", [
          () => sender(ADMIN, "POST", `/owners/${SAHRA.id}/top-up`, { amount: 80, accountId: CASH.bank })(app),
          () => sender(ADMIN, "DELETE", `/owners/${SAHRA.id}`)(app),
        ]);
      });
      const after = await app.rows();
      const deleted = after.user.find((u) => u.id === SAHRA.id)!.is_deleted === true;
      const { sum } = ledgerOf(after, SAHRA);
      // Whichever is first, the other sees it: deleted with nothing owed, or kept with the 80 put in.
      expect({ deleted, sum }).toEqual(deleted ? { deleted: true, sum: 0 } : { deleted: false, sum: 8000 });
      expect(race.answers.map((a) => [a.status, a.status < 300 ? "" : said(a)])).toEqual(
        deleted
          ? [[404, "Owner not found"], [200, ""]]
          : [[201, ""], [400, "Cannot delete an owner whose Owner Ledger balance is $80.00. Pay it out or settle it first."]],
      );
      expect(race.waited).toBe(2);
    },
  },
  {
    title: "an Owner with no Unit but money on the Owner Ledger is not deleted",
    async run(app: SaveRouteApp) {
      await ok(sender(ADMIN, "POST", `/owners/${SAHRA.id}/top-up`, { amount: 80, accountId: CASH.bank })(app), 201);
      const before = await app.rows();
      const refused = await ok(sender(ADMIN, "DELETE", `/owners/${SAHRA.id}`)(app), 400);
      expect(said(refused)).toBe("Cannot delete an owner whose Owner Ledger balance is $80.00. Pay it out or settle it first.");
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
  {
    title: "a Building brought into Property Management and taken out again on the next day: its Units are out, and the period is closed",
    async run(app: SaveRouteApp) {
      await ok(sender(ADMIN, "POST", `/pm/buildings/${JAZEERA}/attachment/units`, { effectiveFrom: "2026-12-01", attach: [UNIT.j3] })(app));
      await ok(sender(ADMIN, "POST", `/pm/buildings/${JAZEERA}/attachment/end`, { effectiveTo: "2026-12-02" })(app));
      const rows = await app.rows();
      expect(rows.pm_rental_units.filter((r) => [UNIT.j1, UNIT.j2, UNIT.j3].includes(String(r.unit_id))).map((r) => [r.unit_id, r.effective_to]).sort()).toEqual([[UNIT.j1, "2026-12-02T00:00:00"], [UNIT.j2, "2026-12-02T00:00:00"], [UNIT.j3, "2026-12-02T00:00:00"]]);
      const again = await ok(sender(ADMIN, "POST", `/pm/buildings/${JAZEERA}/attachment/end`, { effectiveTo: "2026-12-03" })(app), 409);
      expect(said(again)).toBe("This building's period in Property Management has already ended.");
    },
  },
  {
    title: "the same Building brought into Property Management twice at once: one period",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, async () => {
        const race = await app.atOnce("pm_building_attachments", [0, 1].map(() => sender(ADMIN, "POST", `/pm/buildings/${WABERI}/attachment`, ATTACH)).map((s) => () => s(app)));
        expect([race.waited, ...race.answers.map((a) => a.status).sort()]).toEqual([2, 201, 409]);
      });
      expect(changes.pm_building_attachments.added).toHaveLength(1);
      expect(changes.pm_rental_units.added).toHaveLength(2);
    },
  },
  {
    title: "a manager edits an Owner of his own Building, and is refused one of another Company",
    async run(app: SaveRouteApp) {
      const changes = await changesOfRun(app, () => ok(sender(MANAGER, "PUT", `/owners/${NIMCO.id}`, { name: "Nimco Warsame", phone: "+252615550112" })(app)));
      expect(changes.user.changed.map((c) => c.after)).toEqual([expect.objectContaining({ id: NIMCO.id, name: "Nimco Warsame", phone: "+252615550112", is_active: true })]);
      expect(said(await ok(sender(MANAGER, "PUT", `/owners/${D_OWNER.id}`, { name: "Deeqa Ali" })(app), 404))).toBe("Owner not found");
    },
  },
  {
    title: "a manager may not deactivate an Owner, even one of his own Building: 403, and every table as it was",
    async run(app: SaveRouteApp) {
      const before = await app.rows();
      const refused = await ok(sender(MANAGER, "PUT", `/owners/${NIMCO.id}`, { name: "Nimco Warsame", isActive: false })(app), 403);
      expect(said(refused)).toBe("Only an admin can change or delete an owner's login");
      expect(changesOf(before, await app.rows())).toEqual({});
    },
  },
];

// ------------------------------------------------------------------ the reads of Owners (ADR-060; pg-read-routes.ts)

const WRONG_ROLE = { why: "a tenant is refused", actor: TENANT_USER };
const NOBODY = { why: "nobody signed in", actor: null };
/** The asks every read of one Owner shares. NIMCO's Unit is in HODAN (MANAGER's), LUUL's in BAKARA (OTHER_MANAGER's). */
const oneOwner = (more: ReadAsk[] = []): ReadAsk[] => [
  { why: "the usual sender", params: { ownerId: NIMCO.id } },
  { why: "an Owner of another Building", params: { ownerId: LUUL.id } },
  { why: "an Owner with no Unit and no money", params: { ownerId: SAHRA.id } },
  { why: "another Company's Owner", params: { ownerId: D_OWNER.id } },
  { why: "a login that is not an Owner", params: { ownerId: TENANT_USER.id } },
  { why: "bad input: an id that is not an id", params: { ownerId: "not-an-id" } },
  { why: "an id nobody has", params: { ownerId: hexId(0xffff) } },
  { why: "another Company's admin", actor: D_ADMIN, params: { ownerId: NIMCO.id }, mounts: ["admin"] },
  { why: "the admin of a Company without Property Management", actor: P_ADMIN, params: { ownerId: NIMCO.id }, mounts: ["admin"] },
  { why: "a manager is refused the admin mount", actor: MANAGER, params: { ownerId: NIMCO.id }, mounts: ["admin"] },
  { why: "a manager of another Building", actor: OTHER_MANAGER, params: { ownerId: NIMCO.id }, mounts: ["manager"] },
  { why: "another Company's manager", actor: D_MANAGER, params: { ownerId: NIMCO.id }, mounts: ["manager"] },
  { ...WRONG_ROLE, params: { ownerId: NIMCO.id } },
  { ...NOBODY, params: { ownerId: NIMCO.id } },
  ...more.map((ask) => ({ params: { ownerId: NIMCO.id }, ...ask })),
];
const PAGE_ZERO = { why: "bad input: page 0", query: "page=0" };
const OF_BUILDINGS: ReadAsk[] = [
  { why: "of one Building", query: `buildingId=${HODAN}` },
  { why: "of a Building that is not the manager's", query: `buildingId=${BAKARA}` },
  { why: "of another Company's Building", query: `buildingId=${D_BUILDING}` },
];
const OF_LEDGER: ReadAsk[] = [PAGE_ZERO, { why: "without the Ownerships", query: "includeOwnerships=false" }, { why: "one a page, the second page", query: "page=2&limit=1" }];
const reads: ReadRouteCase[] = [
  {
    route: "GET /owners",
    asks: [
      { why: "the first page" },
      { why: "another Company's admin sees its own only", actor: D_ADMIN, mounts: ["admin"] },
      { why: "the admin of a Company without Property Management", actor: P_ADMIN, mounts: ["admin"] },
      { why: "a manager is refused the admin mount", actor: MANAGER, mounts: ["admin"] },
      { why: "a manager of another Building sees his own only", actor: OTHER_MANAGER, mounts: ["manager"] },
      { why: "another Company's manager sees its own only", actor: D_MANAGER, mounts: ["manager"] },
      WRONG_ROLE,
      NOBODY,
      ...OF_BUILDINGS,
      { why: "searched by name", query: "search=NIM" },
      { why: "one a page, the second page", query: "page=2&limit=1" },
      PAGE_ZERO,
    ],
  },
  { route: "GET /owners/:ownerId", asks: oneOwner() },
  // A read that writes, as it did on Express: it puts right the stored Occupancy of the Ownerships it shows. An admin is
  // shown two Owners with a Unit here, a manager one.
  { route: "GET /owners/:ownerId/ledger", mounts: ["admin"], writes: { ownership: "~2" }, asks: oneOwner(OF_LEDGER) },
  { route: "GET /owners/:ownerId/ledger", mounts: ["manager"], writes: { ownership: "~1" }, asks: oneOwner(OF_LEDGER) },
  { route: "GET /owners/:ownerId/summary", asks: oneOwner() },
  {
    route: "GET /owners/:ownerId/units",
    asks: oneOwner([PAGE_ZERO, ...OF_BUILDINGS, { why: "searched by Unit", query: "search=h1" }, { why: "searched by Building", query: "search=hodan" }, { why: "searched, none found", query: "search=nothing" }]),
  },
];

const GROUP = /^\w+ \/api\/v1\/(admin|manager)\/(owners(\/:ownerId(\/(deposit|payout|top-up|withdraw|units\/:unitId\/service-charge))?)?|pm\/buildings\/:buildingId\/attachment(\/(end|start|units))?)$/;
const NOT_SIGNED_IN = { who: "nobody signed in", actor: null, status: 401, error: "Access denied. No token provided." };
proveSaveRoutes({
  name: "owners",
  group: GROUP,
  mounts: {
    admin: { actor: ADMIN, strangers: [{ who: FOREIGN_ADMIN, actor: D_ADMIN, status: 404, error: "Owner not found" }, NO_PM_ADMIN, { who: "a manager", actor: MANAGER, status: 403, error: "Access denied. Insufficient permissions." }, NOT_SIGNED_IN] },
    manager: { actor: MANAGER, strangers: [{ who: FOREIGN_MANAGER, actor: D_MANAGER, status: 404, error: "Owner not found" }, { who: OTHER_BUILDING, actor: OTHER_MANAGER, status: 403, error: "Building not in your assignments" }, { who: "a tenant", actor: TENANT_USER, status: 403, error: "Access denied. Insufficient permissions." }] },
  },
  seed,
  cases,
  also,
  reads: { recording: path.join(__dirname, "__recordings__", "owner-reads.json"), cases: reads },
  named: {},
});
