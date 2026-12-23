import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

/**
 * TICKET 72 - THE EXACT OUTPUT of `GET /financial/invoices`, over a fixture whose tie group
 * STRADDLES THE ROW-50/51 PAGE BOUNDARY.
 *
 * known-bugs-row-order.test.ts pins the `orderBy` the handler SENDS. That is necessary and not
 * sufficient: the bug ticket 72 fixes is not in the orderBy's shape, it is in what the engine
 * returns when the orderBy is not a total order and `skip`/`take` cuts inside a tie. So this file
 * runs the handler against an IN-MEMORY ENGINE that applies the orderBy the handler actually sends
 * - all of its keys, in order - and asserts the rows that come back, by id, exactly.
 *
 * The properties asserted:
 *
 *  1. THE ANSWER DOES NOT DEPEND ON THE ROW LAYOUT. The engine is fed the same rows in three
 *     different physical orders (as loaded, reversed, and interleaved). The measured cause of the
 *     whole difference class was that both engines break an `invoiceDate` tie by physical layout -
 *     MongoDB's $sort flipped the tie order when the same documents were inserted in another order,
 *     and PostgreSQL's differed between two from-nothing loads of byte-identical data. With a total
 *     order the three layouts must answer IDENTICALLY, byte for byte.
 *  2. THE EXACT PAGES, by id, for the default page (limit 50 of 64), `?page=1&limit=5`,
 *     `?page=2&limit=5` and a `buildingId`-filtered uncut list.
 *  3. THE PAGES PARTITION THE LIST: no id on two pages, and page 1 + page 2 = every row.
 *
 * WHAT THE PLANTED CONTROL SAYS THESE TESTS ARE WORTH (`../../../../../docs/docs/findings/
 * M2-invoice-tiebreak-1203/tests/plant-single-key.log`): with the handler reverted to
 * `orderBy: { invoiceDate: "desc" }` and nothing else changed, FOUR of the seven redden - the three
 * exact-output ones and the layout-independence one - and THREE still pass. The three that still
 * pass do so for a reason worth knowing: an in-memory engine cannot reproduce MongoDB's top-K sort,
 * which is what makes the real engine's pages overlap (2 of 93 invoices on BOTH page 1 and page 2,
 * 2 others on neither). So property 3 holds in this file by construction and is NOT evidence about
 * an engine; the evidence for that is the live measurement in the findings directory, and this
 * file's own weight sits on properties 1 and 2.
 *
 * The in-memory engine is deliberately NOT a stable sort over the input order: it compares by the
 * handler's keys and, for rows that tie on ALL of them, falls back to the layout order - so if the
 * handler ever drops back to a non-total order, property 1 reddens instead of passing by luck.
 */

type Row = {
  id: string;
  invoiceNumber: string;
  invoiceDate: Date;
  createdAt: Date;
  buildingId: string;
  companyId: string;
  isDeleted: boolean;
  status: string;
  totalAmount: number;
  paidAmount: number;
  balance: number;
  payments: never[];
};

/*
 * 64 invoices over three invoiceDate values, sized so that the DEFAULT PAGE (limit 50 of 64) cuts
 * INSIDE the third tie group: 20 + 25 + 19 = 64, so rows 46..64 share one day and the row-50/51
 * boundary falls among them. invoiceNumber ascends with creation; createdAt is a second apart,
 * EXCEPT for one pair created in the same millisecond (rows 50 and 51 - the boundary itself), which
 * is what the third key exists for: without `invoiceNumber` those two rows would still be tied and
 * the cut would still be arbitrary.
 */
const DAYS = ["2026-10-01T09:00:00.000Z", "2026-09-01T09:00:00.000Z", "2026-08-01T09:00:00.000Z"];
const GROUP_SIZES = [20, 25, 19];
const BUILDINGS = ["bldg-a", "bldg-b"];

function buildRows(): Row[] {
  const rows: Row[] = [];
  let n = 0;
  GROUP_SIZES.forEach((size, g) => {
    for (let i = 0; i < size; i++) {
      n++;
      // the same-millisecond pair sits exactly on the row-50/51 boundary of the descending list
      const sameMillisecondPair = n === 50 || n === 51;
      rows.push({
        id: `inv-${String(n).padStart(3, "0")}`,
        invoiceNumber: `INV-26-${String(n).padStart(6, "0")}`,
        invoiceDate: new Date(DAYS[g]),
        createdAt: new Date(Date.UTC(2026, 10, 18, 7, 52, sameMillisecondPair ? 50 : n, sameMillisecondPair ? 0 : 0)),
        buildingId: BUILDINGS[n % 2],
        companyId: "c1",
        isDeleted: false,
        status: n % 7 === 0 ? "PAID" : "PENDING",
        totalAmount: 100 + n,
        paidAmount: 0,
        balance: 100 + n,
        payments: [],
      });
    }
  });
  return rows;
}

/** The rows as three different physical layouts of the same set. */
const LAYOUTS: Record<string, (rows: Row[]) => Row[]> = {
  asLoaded: (rows) => [...rows],
  reversed: (rows) => [...rows].reverse(),
  interleaved: (rows) => {
    const out: Row[] = [];
    for (let i = 0; i < rows.length; i++) out.push(rows[i % 2 === 0 ? i / 2 : rows.length - 1 - (i - 1) / 2]);
    return out;
  },
};

const state = vi.hoisted(() => ({ rows: [] as unknown[], lastArgs: null as unknown }));

/**
 * The in-memory engine: it reads the handler's own `where`, `orderBy`, `skip` and `take`, which is
 * what makes this an exact-output test of the handler rather than of a fixture.
 */
function applyQuery(args: {
  where?: Record<string, unknown>;
  orderBy?: unknown;
  skip?: number;
  take?: number;
}): Row[] {
  const rows = state.rows as Row[];
  const where = args.where ?? {};
  let out = rows.filter((r) => {
    if (where.isDeleted !== undefined && r.isDeleted !== where.isDeleted) return false;
    if (where.companyId !== undefined && r.companyId !== where.companyId) return false;
    if (typeof where.buildingId === "string" && r.buildingId !== where.buildingId) return false;
    const st = where.status as undefined | string | { not?: string; in?: string[] };
    if (typeof st === "string" && r.status !== st) return false;
    if (st && typeof st === "object" && st.not !== undefined && r.status === st.not) return false;
    if (st && typeof st === "object" && Array.isArray(st.in) && !st.in.includes(r.status)) return false;
    return true;
  });
  const keys = (Array.isArray(args.orderBy) ? args.orderBy : args.orderBy ? [args.orderBy] : []) as Array<
    Record<string, "asc" | "desc">
  >;
  const layoutRank = new Map(out.map((r, i) => [r.id, i]));
  out = [...out].sort((a, b) => {
    for (const k of keys) {
      const [field, dir] = Object.entries(k)[0];
      const av = a[field as keyof Row];
      const bv = b[field as keyof Row];
      const an = av instanceof Date ? av.getTime() : av;
      const bn = bv instanceof Date ? bv.getTime() : bv;
      if (an === bn) continue;
      const cmp = (an as number | string) < (bn as number | string) ? -1 : 1;
      return dir === "desc" ? -cmp : cmp;
    }
    // tied on EVERY key the handler asked for: the engine falls back to the physical layout
    return (layoutRank.get(a.id) ?? 0) - (layoutRank.get(b.id) ?? 0);
  });
  const skip = args.skip ?? 0;
  return out.slice(skip, args.take === undefined ? undefined : skip + args.take);
}

vi.mock("@/lib/prisma", () => {
  const db = {
    invoice: {
      findMany: async (args: Record<string, unknown>) => {
        state.lastArgs = args;
        return applyQuery(args as never);
      },
      count: async (args: Record<string, unknown>) => applyQuery({ where: args.where as never }).length,
    },
    company: { findFirst: async () => ({ timezone: "Africa/Mogadishu" }) },
  };
  return { default: db };
});

import { InvoicesController } from "./presentation/invoices.controller";
import { ServiceInvoiceRegister } from "./infrastructure/service.invoice-register";

const listInvoices = (req: Request, res: Response) => new InvoicesController(new ServiceInvoiceRegister()).listInvoices(req, res);

type Body = { success: boolean; data: Array<{ id: string }>; pagination: { totalItems: number } };

async function get(query: Record<string, string>): Promise<{ status: number; body: Body }> {
  let status = 200;
  let body: unknown;
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: unknown) {
      body = b;
      return res;
    },
  };
  const req = { params: {}, query, body: {}, user: { id: "a1", companyId: "c1", role: "ADMIN" } };
  await Promise.resolve(listInvoices(req as unknown as Request, res as unknown as Response));
  return { status, body: body as Body };
}

const ids = (b: Body) => b.data.map((r) => r.id);

describe("TICKET 72: GET /financial/invoices returns one exact page, whatever the row layout", () => {
  beforeEach(() => {
    state.rows = LAYOUTS.asLoaded(buildRows());
  });

  it("the fixture really does cut a tie group at the row-50/51 boundary", async () => {
    const r = await get({});
    expect(r.status).toBe(200);
    expect(r.body.pagination.totalItems).toBe(64);
    expect(r.body.data).toHaveLength(50);
    const dayOf = (id: string) => buildRows().find((x) => x.id === id)!.invoiceDate.toISOString();
    expect(dayOf(ids(r.body)[49])).toBe(dayOf(ids(r.body)[48]));
    // and row 51 - the first of page 2 - is in the same tie group as row 50
    const p2 = await get({ page: "2", limit: "50" });
    expect(dayOf(ids(p2.body)[0])).toBe(dayOf(ids(r.body)[49]));
  });

  it("EXACT OUTPUT: the default page (limit 50 of 64), by id", async () => {
    const r = await get({});
    expect(ids(r.body)).toEqual([
      "inv-020", "inv-019", "inv-018", "inv-017", "inv-016", "inv-015", "inv-014", "inv-013", "inv-012", "inv-011",
      "inv-010", "inv-009", "inv-008", "inv-007", "inv-006", "inv-005", "inv-004", "inv-003", "inv-002", "inv-001",
      "inv-045", "inv-044", "inv-043", "inv-042", "inv-041", "inv-040", "inv-039", "inv-038", "inv-037", "inv-036",
      "inv-035", "inv-034", "inv-033", "inv-032", "inv-031", "inv-030", "inv-029", "inv-028", "inv-027", "inv-026",
      "inv-025", "inv-024", "inv-023", "inv-022", "inv-021", "inv-064", "inv-063", "inv-062", "inv-061", "inv-060",
    ]);
  });

  it("EXACT OUTPUT: ?page=1&limit=5 and ?page=2&limit=5, and the two pages do not overlap", async () => {
    const p1 = await get({ page: "1", limit: "5" });
    const p2 = await get({ page: "2", limit: "5" });
    expect(ids(p1.body)).toEqual(["inv-020", "inv-019", "inv-018", "inv-017", "inv-016"]);
    expect(ids(p2.body)).toEqual(["inv-015", "inv-014", "inv-013", "inv-012", "inv-011"]);
    expect(ids(p1.body).filter((i) => ids(p2.body).includes(i))).toEqual([]);
  });

  it("THE PAGES PARTITION THE LIST: every one of the 64 rows on exactly one page, at limit 50 and at limit 5", async () => {
    const seen: string[] = [];
    for (let page = 1; page <= 2; page++) seen.push(...ids((await get({ page: String(page), limit: "50" })).body));
    expect(seen).toHaveLength(64);
    expect(new Set(seen).size).toBe(64);

    const seen5: string[] = [];
    for (let page = 1; page <= 13; page++) seen5.push(...ids((await get({ page: String(page), limit: "5" })).body));
    expect(seen5).toHaveLength(64);
    expect(new Set(seen5).size).toBe(64);
  });

  it("EXACT OUTPUT: a buildingId-filtered UNCUT list (32 of 64, no page boundary)", async () => {
    const r = await get({ buildingId: "bldg-a", limit: "50" });
    expect(r.body.pagination.totalItems).toBe(32);
    expect(ids(r.body)).toEqual([
      "inv-020", "inv-018", "inv-016", "inv-014", "inv-012", "inv-010", "inv-008", "inv-006", "inv-004", "inv-002",
      "inv-044", "inv-042", "inv-040", "inv-038", "inv-036", "inv-034", "inv-032", "inv-030", "inv-028", "inv-026",
      "inv-024", "inv-022", "inv-064", "inv-062", "inv-060", "inv-058", "inv-056", "inv-054", "inv-052", "inv-050",
      "inv-048", "inv-046",
    ]);
  });

  it("THE ROW LAYOUT DOES NOT CHANGE THE ANSWER: three physical orders of the same rows answer identically", async () => {
    const answers: Record<string, string> = {};
    for (const [name, layout] of Object.entries(LAYOUTS)) {
      state.rows = layout(buildRows());
      const bodies = [];
      for (const q of [{}, { page: "1", limit: "5" }, { page: "2", limit: "5" }, { page: "2", limit: "50" }, { buildingId: "bldg-a", limit: "50" }])
        bodies.push((await get(q)).body);
      answers[name] = JSON.stringify(bodies);
    }
    expect(answers.reversed).toBe(answers.asLoaded);
    expect(answers.interleaved).toBe(answers.asLoaded);
  });

  it("the same-millisecond pair on the boundary is ordered by the THIRD key, not by the layout", async () => {
    const rows = buildRows();
    const pair = rows.filter((r) => r.createdAt.getTime() === new Date(Date.UTC(2026, 10, 18, 7, 52, 50, 0)).getTime());
    expect(pair.map((r) => r.id)).toEqual(["inv-050", "inv-051"]);
    expect(pair[0].invoiceDate.toISOString()).toBe(pair[1].invoiceDate.toISOString());
    for (const [name, layout] of Object.entries(LAYOUTS)) {
      state.rows = layout(rows);
      const all = ids((await get({ limit: "50", page: "2" })).body).concat(ids((await get({ limit: "50", page: "1" })).body));
      // invoiceNumber desc inside the tie: 051 before 050, in every layout
      expect(all.indexOf("inv-051"), name).toBeLessThan(all.indexOf("inv-050"));
    }
  });
});
