import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * Ticket 70 - THE TWO PAGINATED MISSING-RELATION SORT SITES, ON THE POSTGRESQL ARM, read O(page)
 * rows and still return MongoDB's page.
 *
 * UnitAssignmentController.listUnitAssignments (unit-centric mode) and
 * OwnerProfileController.listOwnerUnits sort by the OPTIONAL building's name. Ticket 68 made them
 * fetch the WHOLE matching set on PostgreSQL and cut the page after a repartition; this file was
 * written RED against that (rows read = every matching row, whatever the limit) and is green once
 * the sites page the two blocks separately.
 *
 * The database is FakePrisma (the schema, through the real handlers) with ONE overlay on the two
 * sorted delegates: the fake cannot sort through a relation, so `unit.findMany` and
 * `ownership.findMany` are answered as PostgreSQL answers them - the fake filters (where, incl.
 * `building: { is: null }`), the overlay sorts by the site's own orderBy with PostgreSQL's LEFT JOIN
 * NULL placement (NULLS LAST ascending, FIRST descending), then applies skip/take, and COUNTS THE
 * ROWS IT RETURNED to the sorted reads (an orderBy through `building`). The expected pages are MongoDB's order, written out by hand below: the
 * building-less Units first ascending (ticket 68's measurement), then by building name, then by
 * unitNumber. Every name and number is invented.
 */

// The PostgreSQL arm, chosen as the application chooses it (lib/db-provider.ts reads SUKAAN_DB once).
const h = vi.hoisted(() => {
  process.env.SUKAAN_DB = "postgres";
  return {
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  rowsRead: 0,
  orderBys: [] as unknown[],
  };
});
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined, debug: () => undefined } }));
vi.mock("@/lib/prisma", () => {
  type Row = Record<string, unknown>;
  const valueAt = (row: Row, path: string[]): unknown => path.reduce<unknown>((v, k) => (v == null ? null : (v as Row)[k]), row);
  // Flatten one orderBy entry ({ unit: { building: { name: "asc" } } }) into its path and direction.
  const keyOf = (o: Row): { path: string[]; dir: "asc" | "desc" } => {
    const path: string[] = [];
    let cur: unknown = o;
    while (cur && typeof cur === "object") {
      const [k, v] = Object.entries(cur as Row)[0];
      path.push(k);
      cur = v;
    }
    return { path, dir: cur as "asc" | "desc" };
  };
  /** PostgreSQL's ORDER BY: NULL is the LARGEST value (NULLS LAST ascending, NULLS FIRST descending). */
  const postgresSort = (rows: Row[], orderBy: unknown) => {
    const keys = (Array.isArray(orderBy) ? orderBy : [orderBy]).map((o) => keyOf(o as Row));
    return [...rows].sort((a, b) => {
      for (const { path, dir } of keys) {
        const x = valueAt(a, path);
        const y = valueAt(b, path);
        const c = x == null && y == null ? 0 : x == null ? 1 : y == null ? -1 : String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
        if (c !== 0) return dir === "desc" ? -c : c;
      }
      return 0;
    });
  };
  const overlay = (model: "unit" | "ownership", delegate: Row) =>
    new Proxy(delegate, {
      get(target, prop) {
        if (prop !== "findMany") return target[prop as string];
        return async (args: { orderBy?: unknown; skip?: number; take?: number; [k: string]: unknown }) => {
          const { orderBy, skip, take, ...rest } = args;
          // Every relation the sort walks must be selected, or the overlay cannot read the key.
          const all = (await (target.findMany as (a: unknown) => Promise<Row[]>)(rest)) as Row[];
          h.orderBys.push({ model, orderBy });
          let rows = orderBy ? postgresSort(all, orderBy) : all;
          rows = rows.slice(skip ?? 0);
          if (take !== undefined) rows = rows.slice(0, take);
          // Only the SORTED reads count: other reads of the same model (e.g. the occupancy
          // reconcile's own unit lookups) are by id and bounded by the page already.
          if (JSON.stringify(orderBy ?? null).includes('"building"')) h.rowsRead += rows.length;
          return rows;
        };
      },
    });
  return {
    default: new Proxy(
      {},
      {
        get: (_t, prop) => {
          const client = h.db.asGlobalClient as unknown as Record<string | symbol, unknown>;
          if (prop === "unit" || prop === "ownership") return overlay(prop, client[prop] as Row);
          return client[prop];
        },
      },
    ),
  };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import { listUnitAssignments } from "@/controller/admin/owner/UnitAssignmentController";
import { listOwnerUnits } from "@/controller/admin/owner/OwnerProfileController";

const hex = (n: number) => n.toString(16).padStart(24, "0");
const C = hex(0xc0);
const ALPHA = hex(0xb1);
const BETA = hex(0xb2);
const OWNER = hex(0xa1);
const ADMIN = hex(0xad);

// [unit id, building, unitNumber]. Three building-less Units (ADR-028) and five in two buildings.
const UNITS: Array<[string, string | null, string]> = [
  [hex(0x105), BETA, "2"],
  [hex(0x101), null, "N2"],
  [hex(0x106), ALPHA, "1"],
  [hex(0x102), null, "N1"],
  [hex(0x107), BETA, "1"],
  [hex(0x103), null, "N3"],
  [hex(0x108), ALPHA, "2"],
  [hex(0x104), BETA, "3"],
];
const label = (id: string) => {
  const [, b, n] = UNITS.find(([u]) => u === id)!;
  return `${b === null ? "-" : b === ALPHA ? "Alpha" : "Beta"}/${n}`;
};
/** MongoDB's ascending order: missing building FIRST, then building name, then unitNumber. */
const MONGO_ORDER = ["-/N1", "-/N2", "-/N3", "Alpha/1", "Alpha/2", "Beta/1", "Beta/2", "Beta/3"];

function world() {
  const fake = new FakePrisma({ schema: true });
  h.db = fake;
  fake.seed("company", { id: C, name: "Invented Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  fake.seed("user", { id: ADMIN, companyId: C, role: "ADMIN", name: "Ahmed", email: "ahmed@example.test", password: "x", isActive: true, isDeleted: false });
  fake.seed("user", { id: OWNER, companyId: C, role: "PROPERTY_OWNER", name: "Hodan Invented", email: "hodan@example.test", phone: null, password: "x", isActive: true, isDeleted: false });
  fake.seed("building", { id: ALPHA, companyId: C, name: "Alpha", isDeleted: false, isActive: true });
  fake.seed("building", { id: BETA, companyId: C, name: "Beta", isDeleted: false, isActive: true });
  for (const [id, buildingId, unitNumber] of UNITS) {
    fake.seed("unit", { id, companyId: C, buildingId, unitNumber, floorNumber: 1, unitType: "Other", isDeleted: false });
    fake.seed("rentalProfile", { companyId: C, unitId: id, status: "AVAILABLE", monthlyRent: 400 });
    fake.seed("ownership", { companyId: C, unitId: id, ownerId: OWNER, startDate: new Date("2026-08-10T00:00:00.000Z"), endDate: null, isActive: true, isDeleted: false });
  }
}

type Body = { success: boolean; data: any[]; pagination: { totalItems: number; totalPages: number } };
async function call(handler: unknown, query: Record<string, string>, params: Record<string, string> = {}) {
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
    params,
    query,
    body: {},
    baseUrl: "",
    originalUrl: "",
    ip: "127.0.0.1",
    user: { id: ADMIN, email: "ahmed@example.test", companyId: C, role: "ADMIN", name: "Ahmed" },
    socket: { remoteAddress: "127.0.0.1" },
    headers: {},
    get: () => undefined,
  };
  h.rowsRead = 0;
  h.orderBys = [];
  await (handler as (req: Request, res: Response) => unknown)(req as unknown as Request, res as unknown as Response);
  return { status, body, rowsRead: h.rowsRead };
}

const SITES = [
  {
    name: "unit-assignments (UnitAssignmentController.listUnitAssignments, unit-centric)",
    run: (q: Record<string, string>) => call(listUnitAssignments, q),
    labels: (b: Body) => b.data.map((u) => label(u.id)),
  },
  {
    name: "owners/:ownerId/units (OwnerProfileController.listOwnerUnits)",
    run: (q: Record<string, string>) => call(listOwnerUnits, q, { ownerId: OWNER }),
    labels: (b: Body) => b.data.map((r) => label(r.unit.id)),
  },
];

// [case, page, limit, search, the expected MongoDB order of the matching set]. M = 3 unsearched.
const PAGES: Array<[string, number, number, string | undefined, string[]]> = [
  ["page wholly inside the missing block (s < M)", 1, 2, undefined, MONGO_ORDER],
  ["page straddling the boundary (s < M < s + limit)", 1, 5, undefined, MONGO_ORDER],
  ["page starting exactly at the boundary (s = M)", 2, 3, undefined, MONGO_ORDER],
  ["page wholly after the boundary (s > M)", 3, 3, undefined, MONGO_ORDER],
  ["the last, partial page", 2, 5, undefined, MONGO_ORDER],
  ["skip beyond the total", 9, 3, undefined, MONGO_ORDER],
  ["empty missing block (search 'beta')", 2, 2, "beta", ["Beta/1", "Beta/2", "Beta/3"]],
  ["all-missing block (search 'n')", 1, 2, "n", ["-/N1", "-/N2", "-/N3"]],
  ["all-missing block, second page", 2, 2, "n", ["-/N1", "-/N2", "-/N3"]],
];

describe("ticket 70: the paginated missing-relation sites read O(page) rows on PostgreSQL", () => {
  for (const site of SITES) {
    for (const [name, page, limit, search, order] of PAGES) {
      it(`${site.name}: ${name} (page ${page}, limit ${limit}) - MongoDB's page, at most ${limit} rows read`, async () => {
        world();
        const r = await site.run({ page: String(page), limit: String(limit), ...(search ? { search } : {}) });
        expect(r.status).toBe(200);
        const s = (page - 1) * limit;
        expect(site.labels(r.body)).toEqual(order.slice(s, s + limit));
        expect(r.body.pagination.totalItems).toBe(order.length);
        expect(r.body.pagination.totalPages).toBe(Math.max(Math.ceil(order.length / limit), 1));
        // THE BOUND: the sorted delegate returned no more rows than the page holds.
        expect(r.rowsRead).toBeLessThanOrEqual(limit);
      });
    }
  }
});

/*
 * Ticket 70 review follow-up (ticket 95's PR): `building.name asc, unitNumber asc` is NOT a total
 * order. Two building-less Units can share a unitNumber, and so can two Units in two buildings that
 * share a name. With LIMIT/OFFSET pushed into PostgreSQL, a top-N heapsort may split such ties
 * differently from one page's query to the next - a row repeated on two pages, another on none.
 * The PostgreSQL arm's sorted reads therefore end with the row's own `id` (the 5 Dec ruling:
 * determinism wins where MongoDB's own order cannot be reproduced). The overlay sorts STABLY in
 * insertion order, so the tied rows below are seeded in the OPPOSITE of id order: without the
 * tie-break the pages come back in insertion order and this is red.
 */
describe("ticket 70 review: the PostgreSQL arm's sorted reads are total (an id tie-break)", () => {
  const ALPHA2 = hex(0xb3);
  const TIED_NO_BUILDING = hex(0x100); // ties -/N1 (0x102), seeded after it
  const TIED_ALPHA = hex(0x0ff); // in a SECOND building named "Alpha"; ties Alpha/1 (0x106), seeded after it
  function worldWithTies() {
    world();
    h.db.seed("building", { id: ALPHA2, companyId: C, name: "Alpha", isDeleted: false, isActive: true });
    let o = 0;
    for (const [id, buildingId] of [[TIED_NO_BUILDING, null], [TIED_ALPHA, ALPHA2]] as const) {
      h.db.seed("unit", { id, companyId: C, buildingId, unitNumber: buildingId ? "1" : "N1", floorNumber: 1, unitType: "Other", isDeleted: false });
      h.db.seed("rentalProfile", { companyId: C, unitId: id, status: "AVAILABLE", monthlyRent: 400 });
      // ownership ids BELOW every generated one, so the Ownership site's own id tie-break is tested too
      h.db.seed("ownership", { id: hex(++o), companyId: C, unitId: id, ownerId: OWNER, startDate: new Date("2026-08-10T00:00:00.000Z"), endDate: null, isActive: true, isDeleted: false });
    }
  }
  // building-less by unitNumber, then building name, then unitNumber, ties by id
  const EXPECTED = [hex(0x100), hex(0x102), hex(0x101), hex(0x103), hex(0x0ff), hex(0x106), hex(0x108), hex(0x107), hex(0x105), hex(0x104)];
  const unitIds = [(b: Body) => b.data.map((u) => u.id as string), (b: Body) => b.data.map((r) => r.unit.id as string)];

  SITES.forEach((site, i) => {
    it(`${site.name}: one row per page, every tie split by id, no row repeated or lost`, async () => {
      const seen: string[] = [];
      for (let page = 1; page <= EXPECTED.length; page++) {
        worldWithTies();
        const r = await site.run({ page: String(page), limit: "1" });
        expect(r.status).toBe(200);
        expect(r.body.pagination.totalItems).toBe(EXPECTED.length);
        seen.push(...unitIds[i](r.body));
      }
      expect(seen).toEqual(EXPECTED);
    });

    it(`${site.name}: every sorted read ends with { id: "asc" }`, async () => {
      worldWithTies();
      await site.run({ page: "1", limit: "5" });
      const sorted = (h.orderBys as Array<{ orderBy: unknown }>).filter((o) => JSON.stringify(o.orderBy ?? null).includes('"building"'));
      expect(sorted.length).toBeGreaterThan(0);
      for (const o of sorted) expect((o.orderBy as unknown[]).at(-1)).toEqual({ id: "asc" });
    });
  });
});
