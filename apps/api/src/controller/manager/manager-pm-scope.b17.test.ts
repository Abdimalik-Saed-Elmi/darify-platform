import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Brief 17 (the owner's ruling of 13 November 2026), the LISTS: "The per-unit Property Management
 * role decides, only in buildings that have a Property Management period, for the manager's lists,
 * the charge run and the lease form."
 *
 * Dayax: ten flats, a Property Management period from 10 August 2026, four roles (flats 7 to 10; 7, 8
 * and 9 are let, 10 is vacant). Hodan owns flats 1 to 3 and Cali 4 to 6: no role. Zahra owns 7 and 8,
 * Faarax 9 and 10. Waberi Heights is the CONTROL: no period and no role row, three flats, one owner.
 * Hassan manages both buildings.
 *
 * Written to FAIL on the parent (phase-0/boundaries @ 65a58c3: Hassan sees ten flats and Hodan and
 * Cali) and PASS after. FakePrisma with the schema, through the real handlers and report services;
 * only the global client is the fake. The predicate and the money are in
 * src/business/pm/pm-unit-scope.b17.test.ts. Every name and number is invented.
 *
 * NOTE: the fake returns the whole row whatever `select` says, so no row's key list is asserted.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { UnitController } from "@/business/core/unit/presentation/unit.controller";
import { ListBuildingUnits, ListCompanyUnits } from "@/business/core/unit/application/read-units";
import { PrismaUnitRepository } from "@/business/core/unit/infrastructure/prisma-unit.repository";
import { pmUnitFacts } from "@/business/pm/unit-facts";
import { getAllBuildings, getBuildingById, getBuildingReport } from "@/controller/admin/building/BuildingController";
import { listOwners } from "@/controller/admin/owner/OwnerController";
import { listUnitAssignments } from "@/controller/admin/owner/UnitAssignmentController";
import { getAdminPropertyDashboard } from "@/controller/admin/dashboard/DashboardController";
import { getOccupancySnapshot } from "@/services/report/occupancy.service";
import { getOccupancyVacancyReport } from "@/services/report/occupancy-vacancy.service";
import { getManagerDashboard } from "./ManagerController";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const DAYAX = hex(0xb1);
const WABERI = hex(0xb2);
const ATTACHMENT = hex(0xa77);
const flat = (n: number) => hex(0x100 + n);
const W1 = hex(0x201);
const W2 = hex(0x202);
const W3 = hex(0x203);
const HODAN = hex(0x0a1);
const CALI = hex(0x0a2);
const ZAHRA = hex(0x0a3);
const FAARAX = hex(0x0a4);
const MARYAN = hex(0x0a5);
const ADMIN = hex(0xad);
const HASSAN = hex(0xae);
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date("2026-11-13T09:00:00Z");

/*
 * #108: the two unit lists are NestJS's (src/business/core/unit); their Express handlers are deleted. They are driven
 * here through the real controller with the services the module binds (the others are not reached by these tests).
 */
const unitRepo = new PrismaUnitRepository(pmUnitFacts);
const unitController = new UnitController(
  new ListBuildingUnits(unitRepo, pmUnitFacts), undefined as never, undefined as never, undefined as never, undefined as never, undefined as never,
  new ListCompanyUnits(unitRepo, pmUnitFacts), undefined as never, undefined as never, undefined as never, undefined as never,
);
const listCompanyUnits = (req: Request, res: Response) => unitController.listCompany(req as never, res);
const listUnits = (req: Request, res: Response) => unitController.list(req as never, res);

type Body = { success: boolean; data: any; meta?: any; pagination?: any; error?: unknown; code?: string };

/** One request through a handler. `manager: true` is Hassan, scoped as `requireManagerScope` scopes him. */
function call(handler: unknown, opts: { query?: Record<string, string>; params?: Record<string, string>; manager?: boolean } = {}) {
  let status = 200;
  let body = {} as Body;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: Body) {
      body = b;
      return res;
    },
  };
  const req = {
    params: opts.params ?? {},
    query: opts.query ?? {},
    body: {},
    baseUrl: "",
    originalUrl: "",
    ip: "127.0.0.1",
    user: opts.manager
      ? { id: HASSAN, email: "hassan@example.test", companyId: C, role: "MANAGER", name: "Hassan", buildingIds: [DAYAX, WABERI] }
      : { id: ADMIN, email: "ahmed@example.test", companyId: C, role: "ADMIN", name: "Ahmed" },
    ...(opts.manager ? { managerScope: { companyId: C, buildingIds: [DAYAX, WABERI] } } : {}),
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  return Promise.resolve((handler as (req: Request, res: Response) => unknown)(req as unknown as Request, res as unknown as Response)).then(() => ({ status, body }));
}

const numbers = (rows: Array<{ unitNumber: string }>) => rows.map((r) => r.unitNumber).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
const names = (rows: Array<{ name: string }>) => rows.map((r) => r.name).sort();
const role = (n: number) => h.db.all("rentalUnit").find((r) => r.unitId === flat(n))!;
const attachment = () => h.db.all("pmBuildingAttachment").find((a) => a.id === ATTACHMENT)!;

function world() {
  const fake = new FakePrisma({ schema: true });
  h.db = fake;
  fake.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  fake.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Ahmed", email: "ahmed@example.test", password: "x", isActive: true, isDeleted: false });
  fake.seed("user", { id: HASSAN, companyId: C, role: "MANAGER", name: "Hassan", email: "hassan@example.test", password: "x", isActive: true, isDeleted: false });
  fake.seed("building", { id: DAYAX, companyId: C, name: "Dayax", isDeleted: false, isActive: true });
  fake.seed("building", { id: WABERI, companyId: C, name: "Waberi Heights", isDeleted: false, isActive: true });

  const owner = (id: string, name: string) =>
    fake.seed("user", { id, companyId: C, role: "PROPERTY_OWNER", name, email: `${name.split(" ")[0].toLowerCase()}@example.test`, phone: null, password: "x", isActive: true, isDeleted: false });
  owner(HODAN, "Hodan Invented");
  owner(CALI, "Cali Invented");
  owner(ZAHRA, "Zahra Invented");
  owner(FAARAX, "Faarax Invented");
  owner(MARYAN, "Maryan Invented");

  const unit = (id: string, buildingId: string, unitNumber: string, ownerId: string | null, from: string) => {
    fake.seed("unit", { id, companyId: C, buildingId, unitNumber, floorNumber: 1, unitType: "Other", isDeleted: false });
    fake.seed("rentalProfile", { companyId: C, unitId: id, status: "AVAILABLE", monthlyRent: 400 });
    if (ownerId) fake.seed("ownership", { companyId: C, unitId: id, ownerId, startDate: D(from), endDate: null, isActive: true, isDeleted: false });
  };
  const ownerOfFlat = (n: number) => (n <= 3 ? HODAN : n <= 6 ? CALI : n <= 8 ? ZAHRA : FAARAX);
  for (let n = 1; n <= 10; n++) unit(flat(n), DAYAX, String(n), ownerOfFlat(n), "2026-08-10");
  unit(W1, WABERI, "W1", MARYAN, "2026-01-01");
  unit(W2, WABERI, "W2", MARYAN, "2026-01-01");
  unit(W3, WABERI, "W3", null, "2026-01-01");

  fake.seed("pmBuildingAttachment", { id: ATTACHMENT, companyId: C, buildingId: DAYAX, effectiveFrom: D("2026-08-10"), effectiveTo: null, openSlot: "OPEN" });
  for (let n = 7; n <= 10; n++) fake.seed("rentalUnit", { companyId: C, unitId: flat(n), effectiveFrom: D("2026-08-10"), effectiveTo: null });

  // Flats 7, 8 and 9 are let; flat 10 is in Property Management and vacant.
  for (const n of [7, 8, 9]) {
    fake.seed("lease", { companyId: C, unitId: flat(n), startDate: D("2026-09-01"), endDate: D("2027-08-31"), rentAmount: 400, status: "ACTIVE", occupantType: "TENANT", isDeleted: false, isArchived: false, isHistorical: false, paymentFrequency: "MONTHLY", billingPeriodMonths: 1 });
  }
  return fake;
}

/** The buildings as they were before any tick: no period row and no role row anywhere. */
function neverTicked() {
  h.db.state.collections.set("pmBuildingAttachment", []);
  h.db.state.collections.set("rentalUnit", []);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  world();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("brief 17: the manager's Units", () => {
  it("Hassan's Units in Dayax are the four in Property Management, not the ten flats", async () => {
    const out = await call(listCompanyUnits, { manager: true, query: { buildingId: DAYAX } });
    expect(out.status).toBe(200);
    expect(numbers(out.body.data)).toEqual(["7", "8", "9", "10"]);
    // Across both his buildings: Dayax's four and all three of Waberi (no period there).
    const all = await call(listCompanyUnits, { manager: true });
    expect(numbers(all.body.data)).toEqual(["7", "8", "9", "10", "W1", "W2", "W3"]);
    // The building's own unit list answers the same.
    const ofBuilding = await call(listUnits, { manager: true, params: { buildingId: DAYAX } });
    expect(numbers(ofBuilding.body.data)).toEqual(["7", "8", "9", "10"]);
  });

  it("the administrator's Units register stays whole: all ten flats", async () => {
    const out = await call(listCompanyUnits, { query: { buildingId: DAYAX } });
    expect(numbers(out.body.data)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    const ofBuilding = await call(listUnits, { params: { buildingId: DAYAX } });
    expect(numbers(ofBuilding.body.data)).toHaveLength(10);
  });

  it("a role that has ended, and an ended period, take the flats off Hassan's list", async () => {
    Object.assign(role(7), { effectiveTo: D("2026-11-12") }); // ended yesterday
    expect(numbers((await call(listCompanyUnits, { manager: true, query: { buildingId: DAYAX } })).body.data)).toEqual(["8", "9", "10"]);
    for (let n = 8; n <= 10; n++) Object.assign(role(n), { effectiveTo: D("2026-11-12") });
    Object.assign(attachment(), { effectiveTo: D("2026-11-12"), openSlot: ATTACHMENT });
    expect((await call(listCompanyUnits, { manager: true, query: { buildingId: DAYAX } })).body.data).toEqual([]);
    // The control is untouched by any of it.
    expect(numbers((await call(listCompanyUnits, { manager: true, query: { buildingId: WABERI } })).body.data)).toEqual(["W1", "W2", "W3"]);
  });

  it("THE CONTROL: with no period anywhere Hassan lists every flat, as before", async () => {
    neverTicked();
    expect(numbers((await call(listCompanyUnits, { manager: true, query: { buildingId: DAYAX } })).body.data)).toHaveLength(10);
    expect(numbers((await call(listCompanyUnits, { manager: true })).body.data)).toHaveLength(13);
  });
});

describe("brief 17: the lease form's unit picker", () => {
  it("offers only vacant flats in Property Management, to the manager and to the administrator", async () => {
    for (const manager of [true, false]) {
      const out = await call(listCompanyUnits, { manager, query: { buildingId: DAYAX, forLeaseAssignment: "true" } });
      expect(numbers(out.body.data)).toEqual(["10"]);
      const ofBuilding = await call(listUnits, { manager, params: { buildingId: DAYAX }, query: { forLeaseAssignment: "true" } });
      expect(numbers(ofBuilding.body.data)).toEqual(["10"]);
    }
  });

  it("keeps the lease's own flat selectable when the form asks for it", async () => {
    const out = await call(listCompanyUnits, { query: { buildingId: DAYAX, forLeaseAssignment: "true", includeUnitId: flat(8) } });
    expect(numbers(out.body.data)).toEqual(["8", "10"]);
  });

  it("THE CONTROL: Waberi's vacant flats are all offered, and Dayax's ten once it was never ticked", async () => {
    expect(numbers((await call(listCompanyUnits, { query: { buildingId: WABERI, forLeaseAssignment: "true" } })).body.data)).toEqual(["W1", "W2", "W3"]);
    neverTicked();
    expect(numbers((await call(listCompanyUnits, { query: { buildingId: DAYAX, forLeaseAssignment: "true" } })).body.data)).toEqual(["1", "2", "3", "4", "5", "6", "10"]);
  });
});

describe("brief 17: the manager's Owners", () => {
  it("leaves out Hodan and Cali, whose only flats are outside Property Management", async () => {
    const out = await call(listOwners, { manager: true });
    expect(out.status).toBe(200);
    expect(names(out.body.data)).toEqual(["Faarax Invented", "Maryan Invented", "Zahra Invented"]);
    expect(out.body.pagination).toMatchObject({ totalItems: 3 });
    expect(out.body.meta).toMatchObject({ active: 3, withUnits: 3 });
    const dayax = await call(listOwners, { manager: true, query: { buildingId: DAYAX } });
    expect(names(dayax.body.data)).toEqual(["Faarax Invented", "Zahra Invented"]);
  });

  it("keeps an owner with no flat yet, and an owner with one flat in and one out", async () => {
    h.db.seed("user", { id: hex(0x0a6), companyId: C, role: "PROPERTY_OWNER", name: "Nuur Invented", email: "nuur@example.test", password: "x", isActive: true, isDeleted: false });
    // Cali buys flat 10 as well (a second live Ownership row for the test; flat 10 is in Property Management).
    h.db.seed("ownership", { companyId: C, unitId: flat(10), ownerId: CALI, startDate: D("2026-10-01"), endDate: null, isActive: true, isDeleted: false });
    const out = await call(listOwners, { manager: true });
    expect(names(out.body.data)).toEqual(["Cali Invented", "Faarax Invented", "Maryan Invented", "Nuur Invented", "Zahra Invented"]);
  });

  it("the administrator's Owners register stays whole: all five", async () => {
    const out = await call(listOwners);
    expect(names(out.body.data)).toEqual(["Cali Invented", "Faarax Invented", "Hodan Invented", "Maryan Invented", "Zahra Invented"]);
    expect(out.body.pagination).toMatchObject({ totalItems: 5 });
  });

  it("THE CONTROL: with no period anywhere Hassan's Owners list is what it was", async () => {
    neverTicked();
    const out = await call(listOwners, { manager: true });
    expect(names(out.body.data)).toHaveLength(5);
    expect(names((await call(listOwners, { manager: true, query: { buildingId: DAYAX } })).body.data)).toEqual(["Cali Invented", "Faarax Invented", "Hodan Invented", "Zahra Invented"]);
  });
});

describe("brief 17: the manager's dashboard, buildings and unit assignments", () => {
  it("the dashboard counts four units in Dayax, three let and one vacant; not ten with seven vacant", async () => {
    const out = await call(getManagerDashboard, { manager: true, query: { buildingId: DAYAX } });
    expect(out.status).toBe(200);
    expect(out.body.data.counts).toMatchObject({ units: 4, leasesActive: 3 });
    expect(out.body.data.unitsByOccupancy).toMatchObject({ rented: 3, ownerOccupied: 0, vacant: 1 });
    expect(out.body.data.unitsByStatus).toMatchObject({ AVAILABLE: 1, OCCUPIED: 3 });
    // Both buildings: Dayax's four and Waberi's three (all vacant).
    const both = await call(getManagerDashboard, { manager: true });
    expect(both.body.data.counts).toMatchObject({ units: 7 });
    expect(both.body.data.unitsByOccupancy).toMatchObject({ rented: 3, vacant: 4 });
  });

  it("THE CONTROL: the dashboard of a manager whose buildings were never ticked counts every flat", async () => {
    neverTicked();
    const out = await call(getManagerDashboard, { manager: true, query: { buildingId: DAYAX } });
    expect(out.body.data.counts).toMatchObject({ units: 10 });
    expect(out.body.data.unitsByOccupancy).toMatchObject({ rented: 3, vacant: 7 });
  });

  it("the buildings list, the building page and the building report count the flats in Property Management for Hassan", async () => {
    const list = await call(getAllBuildings, { manager: true });
    const byName = (rows: Array<{ name: string; metrics: unknown }>, name: string) => rows.find((b) => b.name === name)!;
    expect(byName(list.body.data, "Dayax").metrics).toMatchObject({ totalUnits: 4, propertyOwners: 2 });
    expect(byName(list.body.data, "Waberi Heights").metrics).toMatchObject({ totalUnits: 3, propertyOwners: 1 });

    const page = await call(getBuildingById, { manager: true, params: { buildingId: DAYAX } });
    expect(page.status).toBe(200);
    expect(page.body.data.units).toHaveLength(4);

    const report = await call(getBuildingReport, { manager: true, params: { buildingId: DAYAX } });
    expect(report.status).toBe(200);
    expect(report.body.data.metrics).toMatchObject({ totalUnits: 4 });
  });

  it("the administrator's buildings list and building page are unchanged: ten flats, four owners", async () => {
    const list = await call(getAllBuildings);
    expect(list.body.data.find((b: { name: string }) => b.name === "Dayax").metrics).toMatchObject({ totalUnits: 10, propertyOwners: 4 });
    const page = await call(getBuildingById, { params: { buildingId: DAYAX } });
    expect(page.body.data.units).toHaveLength(10);
  });

  it("unit assignments: Hassan's list has the four flats and their owners; the administrator's has the ten", async () => {
    const mine = await call(listUnitAssignments, { manager: true, query: { buildingId: DAYAX, assignedOnly: "true" } });
    expect(mine.status).toBe(200);
    expect(numbers(mine.body.data)).toEqual(["7", "8", "9", "10"]);
    expect(mine.body.meta).toMatchObject({ assigned: 4, totalUnits: 4, unassigned: 0 });
    expect([...new Set(mine.body.data.map((r: { assignment: { owner: { name: string } } }) => r.assignment.owner.name))].sort()).toEqual(["Faarax Invented", "Zahra Invented"]);

    const whole = await call(listUnitAssignments, { query: { buildingId: DAYAX, assignedOnly: "true" } });
    expect(numbers(whole.body.data)).toHaveLength(10);
    expect(whole.body.meta).toMatchObject({ assigned: 10, totalUnits: 10 });
  });
});

describe("brief 17: the administrator's Property Management reports", () => {
  it("the vacancy report lists and counts only flats in Property Management in Dayax; Waberi whole", async () => {
    const dayax = await getOccupancyVacancyReport({ companyId: C, buildingIds: [DAYAX] });
    expect(numbers(dayax.rows)).toEqual(["7", "8", "9", "10"]);
    expect(dayax.kpis).toMatchObject({ totalApartments: 4, rented: { count: 3 }, vacant: { count: 1, percentage: 25 } });
    const company = await getOccupancyVacancyReport({ companyId: C });
    expect(company.kpis).toMatchObject({ totalApartments: 7, vacant: { count: 4 } });
  });

  it("the occupancy report reads Dayax as three of four, not three of ten", async () => {
    const snap = await getOccupancySnapshot({ companyId: C });
    expect(snap.buildings.find((b) => b.buildingId === DAYAX)).toMatchObject({ total: 4, occupied: 3, vacant: 1, occupancyRate: 0.75 });
    expect(snap.buildings.find((b) => b.buildingId === WABERI)).toMatchObject({ total: 3, occupied: 0, vacant: 3 });
    expect(snap.totals).toMatchObject({ total: 7, occupied: 3, vacant: 4 });
  });

  it("THE CONTROL: with no period anywhere both reports are what they were", async () => {
    neverTicked();
    expect((await getOccupancyVacancyReport({ companyId: C, buildingIds: [DAYAX] })).kpis).toMatchObject({ totalApartments: 10, vacant: { count: 7 } });
    expect((await getOccupancySnapshot({ companyId: C })).buildings.find((b) => b.buildingId === DAYAX)).toMatchObject({ total: 10, occupied: 3, vacant: 7, occupancyRate: 0.3 });
  });

  it("the administrator's dashboard: total units stays ten (the register); vacancy and occupancy are of the four", async () => {
    const out = await call(getAdminPropertyDashboard, { query: { buildingId: DAYAX } });
    expect(out.status).toBe(200);
    expect(out.body.data.counts).toMatchObject({ units: 10, propertyOwners: 5 });
    expect(out.body.data.unitsByOccupancy).toMatchObject({ rented: 3, ownerOccupied: 0, vacant: 1 });
    expect(out.body.data.buildingsOverview).toMatchObject([{ id: DAYAX, unitCount: 4, occupiedCount: 3, occupancyRate: 0.75 }]);
  });
});
