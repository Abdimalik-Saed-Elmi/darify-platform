/**
 * TICKET 94: `getLedgerTotals` on PostgreSQL, against a REAL PostgreSQL.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database the test may write a schema into
 * (it creates and drops its own schema, `t94_ledger_totals_<pid>`, holding only a `journal_line` table
 * cut from migrations-postgres/0001). Without it the file reports itself skipped. Issue #111: CI's gate
 * job sets it (its own `ledger_totals_ci` database on the PostgreSQL 16 service), and
 * scripts/suite-shards.js registers this file in POSTGRES_SUITES - a skip fails the gate unless the run
 * declares --no-postgres AND the URL is unset. Ticket 94's hand-run JSON stays committed in
 * docs/docs/findings/M2-ticket94-ledger-totals-in-sql/; the cutover re-run is in plan 94's Outcome.
 *
 *  1. THE BOUND: N journal lines over A accounts cross the wire as at most A rows (ticket 92's read
 *     moved N).
 *  2. THE PROPERTY: each total equals exactSum over the same stored doubles, bit for bit, for
 *     thousands of random cent groups and adversarial groups.
 *  3. THE WINDOW: from / asOf / bookRef / ledgerAccountIds select exactly the lines Prisma's own
 *     `where` selects (compared with findMany + exactSum, ticket 92's read, on the same rows).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { exactSum } from "@/utils/exact-sum";

const URL_ = process.env.LEDGER_TOTALS_PG_URL ?? "";
const API = path.resolve(__dirname, "..", "..", "..");
const REPO = path.resolve(API, "..", "..");
const SCHEMA = `t94_ledger_totals_${process.pid}`;
const C = "company-t94";

type Client = {
  $executeRawUnsafe: (q: string, ...v: unknown[]) => Promise<number>;
  $queryRawUnsafe: <T>(q: string, ...v: unknown[]) => Promise<T>;
  $disconnect: () => Promise<void>;
  journalLine: { findMany: (a: unknown) => Promise<{ ledgerAccountId: string; debit: number; credit: number }[]> };
};
type Totals = Map<string, { debit: number; credit: number }>;
type GetLedgerTotals = (db: unknown, companyId: string, o?: { from?: Date; asOf?: Date; ledgerAccountIds?: string[]; bookRef?: string }) => Promise<Totals>;

let client: Client;
let getLedgerTotals: GetLedgerTotals;
let rowsCrossed = 0;

/** The client, with every row it hands back from journalLine.findMany or a raw query counted. */
function counted(db: Client): unknown {
  return new Proxy(db as object, {
    get(t, k, r) {
      const v = Reflect.get(t, k, r);
      if (k === "journalLine") {
        return new Proxy(v as object, {
          get(t2, k2, r2) {
            const f = Reflect.get(t2, k2, r2);
            if (k2 !== "findMany") return f;
            return async (a: unknown) => {
              const rows = await (f as (a: unknown) => Promise<unknown[]>).call(t2, a);
              rowsCrossed += rows.length;
              return rows;
            };
          },
        });
      }
      if (k === "$queryRaw" || k === "$queryRawUnsafe") {
        return async (...a: unknown[]) => {
          const rows = await (v as (...a: unknown[]) => Promise<unknown[]>).apply(t, a);
          rowsCrossed += rows.length;
          return rows;
        };
      }
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
}

type Line = { a: string; debit: number; credit: number; date?: string; bookRef?: string | null; company?: string };
let seq = 0;

// String(-0) is "0", which would store +0: the sign of zero is sent explicitly.
const text = (x: number) => (Object.is(x, -0) ? "-0" : String(x));

async function insert(lines: Line[]) {
  // Each double travels as its shortest round-trip text (String(x)); float8in (strtod) parses it back to
  // the same double. The read-back check below proves that for every line rather than assuming it.
  for (let i = 0; i < lines.length; i += 5000) {
    const part = lines.slice(i, i + 5000);
    await client.$executeRawUnsafe(
      `INSERT INTO journal_line (id, company_id, book_ref, journal_entry_id, ledger_account_id, debit, credit, "date")
       SELECT 'l' || n, c, b, 'je', a, d::float8, k::float8, dt::timestamp(3)
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[]) AS u(n, c, b, a, d, k, dt)`,
      part.map(() => String(++seq)),
      part.map((l) => l.company ?? C),
      part.map((l) => l.bookRef ?? null),
      part.map((l) => l.a),
      part.map((l) => text(l.debit)),
      part.map((l) => text(l.credit)),
      part.map((l) => l.date ?? "2026-01-15T00:00:00.000Z"),
    );
  }
}

const bitsOf = (x: number) => {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, x);
  return dv.getBigUint64(0).toString(16).padStart(16, "0");
};

const sum = (xs: number[]) => exactSum(xs);
const reference = (lines: Line[]) => {
  const by = new Map<string, { d: number[]; c: number[] }>();
  for (const l of lines) {
    const t = by.get(l.a) ?? { d: [], c: [] };
    t.d.push(l.debit);
    t.c.push(l.credit);
    by.set(l.a, t);
  }
  return new Map([...by].map(([a, t]) => [a, { debit: sum(t.d), credit: sum(t.c) }]));
};

// A seeded generator, so a failure names the case it failed on and can be replayed.
let state = 0x9e3779b9;
const rnd = () => {
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  return (state >>> 0) / 4294967296;
};
const cents = (max: number) => Math.round(rnd() * max) / 100;

describe.skipIf(!URL_)("getLedgerTotals on a real PostgreSQL (ticket 94)", () => {
  beforeAll(async () => {
    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", URL_);
    const pg = createRequire(__filename)(path.join(API, "node_modules", ".prisma", "client-postgres")) as {
      PrismaClient: new (o: unknown) => Client;
    };
    const admin = new pg.PrismaClient({ datasources: { db: { url: URL_ } } });
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${SCHEMA}"`);
    const ddl = fs.readFileSync(path.join(API, "prisma", "migrations-postgres", "0001_prisma_baseline.sql"), "utf8");
    const table = /CREATE TABLE "journal_line" \([\s\S]*?\n\);/.exec(ddl);
    if (!table) throw new Error("journal_line's CREATE TABLE was not found in 0001");
    await admin.$executeRawUnsafe(table[0].replace('CREATE TABLE "journal_line"', `CREATE TABLE "${SCHEMA}"."journal_line"`));
    await admin.$disconnect();
    const sep = URL_.includes("?") ? "&" : "?";
    client = new pg.PrismaClient({ datasources: { db: { url: `${URL_}${sep}schema=${SCHEMA}` } } });
    ({ getLedgerTotals } = (await import("./books.service")) as unknown as { getLedgerTotals: GetLedgerTotals });
  }, 120_000);

  afterAll(async () => {
    if (!client) return;
    await client.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await client.$disconnect();
    vi.unstubAllEnvs();
  });

  const reset = async () => {
    await client.$executeRawUnsafe(`TRUNCATE journal_line`);
  };

  it("1. the bound: 20,000 lines over 7 accounts cross the wire as at most 7 rows", async () => {
    await reset();
    const lines: Line[] = Array.from({ length: 20_000 }, (_, i) => ({ a: `acct-${i % 7}`, debit: cents(1e6), credit: cents(1e6) }));
    await insert(lines);
    rowsCrossed = 0;
    const got = await getLedgerTotals(counted(client), C);
    expect(got.size).toBe(7);
    expect(rowsCrossed).toBeLessThanOrEqual(7);
    for (const [a, t] of reference(lines)) expect(got.get(a)).toEqual(t);
  }, 120_000);

  it("2. the property: every total equals exactSum of the same stored doubles, bit for bit", async () => {
    await reset();
    const groups: number[][] = [];
    // (a) random cent groups of the sizes MongoDB missed on (ticket 92): 3, 10, 50, 200 lines.
    for (const size of [1, 2, 3, 5, 10, 50, 200]) for (let g = 0; g < 600; g++) groups.push(Array.from({ length: size }, () => (rnd() < 0.15 ? -1 : 1) * cents(1e7)));
    // (b) adversarial: decimals that are not exact in binary, cancellation around 2^53, huge and tiny together,
    // half-way cases for the final rounding, subnormals, signed zeros, and ticket 92's MongoDB counterexamples.
    const t92 = JSON.parse(fs.readFileSync(path.join(REPO, "docs/docs/findings/M2-ticket92-post-backfill-chart-and-units/chart/mongo-sum-is-not-exact.json"), "utf8")) as { examples: { lines: number[] }[] };
    const adversarial: number[][] = [
      [0.1, 0.2], [0.1, 0.2, 0.3], [0.1, 0.1, 0.1, -0.3], Array(10).fill(0.1),
      [1e16, 1], [1e16, 1, 1], [2 ** 53, 1], [2 ** 53, 1, 1], [2 ** 53, -1, 0.5], [1e16 + 2, -1e16, 0.01],
      [1e100, 1, -1e100], [1e300, 1e-300, -1e300], [1e15, 0.01, 0.01, 0.01], [999999999999.99, 0.01],
      [1, 2 ** -53], [1, 2 ** -53, 2 ** -1000], [1, -(2 ** -54), -(2 ** -1000)], [1 + 2 ** -52, 2 ** -53],
      [5e-324], [5e-324, 5e-324, -5e-324], [2.2250738585072014e-308, -5e-324], [Number.MAX_VALUE, -Number.MAX_VALUE, 1],
      [0], [-0], [-0, -0], [0.5, -0.5], [32611.46, -0.01, 0.01], [60882.3, 6029.2, 5170.1, 5254, 2565.4],
      [1.7976931348623157e308, -1e292], [1e308, -1e308, 1e308],
      ...t92.examples.map((e) => e.lines),
      ...t92.examples.map((e) => [...e.lines].reverse()),
    ];
    for (const g of adversarial) groups.push(g);
    // (c) random doubles of any exponent, mixed signs, cancellation-heavy.
    for (let g = 0; g < 1500; g++) {
      const n = 2 + Math.floor(rnd() * 12);
      const xs = Array.from({ length: n }, () => (rnd() < 0.5 ? -1 : 1) * rnd() * 2 ** Math.floor(rnd() * 200 - 100));
      xs.push(-exactSum(xs) * (rnd() < 0.5 ? 1 : 1 + 2 ** -50));
      groups.push(xs);
    }
    // Debit gets the group, credit gets the same group reversed and negated: two independent totals per account.
    const lines: Line[] = [];
    groups.forEach((g, i) => g.forEach((x, j) => lines.push({ a: `g${i}`, debit: x, credit: -g[g.length - 1 - j] })));
    await insert(lines);
    const stored = await client.$queryRawUnsafe<{ n: string; d: string; k: string }[]>(
      `SELECT substr(id, 2) AS n, encode(float8send(debit), 'hex') AS d, encode(float8send(credit), 'hex') AS k FROM journal_line ORDER BY id`,
    );
    const firstSeq = seq - lines.length + 1;
    const channelMisses = stored.filter((r) => {
      const l = lines[Number(r.n) - firstSeq];
      return bitsOf(l.debit) !== r.d || bitsOf(l.credit) !== r.k;
    });
    expect(stored.length).toBe(lines.length);
    expect(channelMisses.map((r) => ({ ...r, want: lines[Number(r.n) - firstSeq] })), "every double reached PostgreSQL bit for bit").toEqual([]);

    rowsCrossed = 0;
    const got = await getLedgerTotals(counted(client), C);
    expect(rowsCrossed).toBe(groups.length);
    const misses: string[] = [];
    let compared = 0;
    for (const [a, want] of reference(lines)) {
      const t = got.get(a);
      compared += 2;
      if (!t || !Object.is(t.debit, want.debit) || !Object.is(t.credit, want.credit)) misses.push(`${a}: got ${JSON.stringify(t)} want ${JSON.stringify(want)}`);
    }
    const stats = { groups: groups.length, lines: lines.length, totalsCompared: compared, bitForBitMisses: misses.length, adversarialGroups: adversarial.length };
    if (process.env.LEDGER_TOTALS_STATS_OUT) fs.writeFileSync(process.env.LEDGER_TOTALS_STATS_OUT, JSON.stringify(stats, null, 2) + "\n");
    expect(misses).toEqual([]);
    expect(compared).toBeGreaterThanOrEqual(11000);
  }, 300_000);

  it("3. the window: from / asOf / bookRef / ledgerAccountIds pick the same lines as Prisma's where", async () => {
    await reset();
    const lines: Line[] = [];
    const dates = ["2025-12-31T23:59:59.999Z", "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.001Z", "2026-06-30T12:00:00.000Z", "2026-12-31T23:59:59.999Z"];
    for (let i = 0; i < 3000; i++) {
      lines.push({ a: `w${i % 9}`, debit: cents(1e5), credit: cents(1e5), date: dates[i % dates.length], bookRef: i % 4 === 0 ? "assoc:x" : null, company: i % 11 === 0 ? "other" : C });
    }
    await insert(lines);
    const old = async (o: Parameters<GetLedgerTotals>[2] = {}) => {
      // Ticket 92's read, verbatim in effect: Prisma's own where, every line, exactSum.
      const rows = await client.journalLine.findMany({
        where: {
          companyId: C,
          ...(o.bookRef ? { bookRef: o.bookRef } : { bookRef: null }),
          ...(o.asOf || o.from ? { date: { ...(o.from ? { gte: o.from } : {}), ...(o.asOf ? { lte: o.asOf } : {}) } } : {}),
          ...(o.ledgerAccountIds ? { ledgerAccountId: { in: o.ledgerAccountIds } } : {}),
        },
        select: { ledgerAccountId: true, debit: true, credit: true },
      });
      return reference(rows.map((r) => ({ a: r.ledgerAccountId, debit: r.debit, credit: r.credit })));
    };
    const d = (s: string) => new Date(s);
    const cases: Parameters<GetLedgerTotals>[2][] = [
      {},
      { asOf: d("2026-01-01T00:00:00.000Z") },
      { from: d("2026-01-01T00:00:00.000Z") },
      { from: d("2026-01-01T00:00:00.001Z"), asOf: d("2026-06-30T12:00:00.000Z") },
      { bookRef: "assoc:x" },
      { bookRef: "assoc:x", asOf: d("2025-12-31T23:59:59.999Z") },
      { ledgerAccountIds: ["w1", "w3", "nope"] },
      { ledgerAccountIds: [] },
      { bookRef: "" },
    ];
    for (const o of cases) {
      const want = await old(o);
      const got = await getLedgerTotals(client, C, o);
      expect([...got].sort(), JSON.stringify(o)).toEqual([...want].sort());
    }
  }, 120_000);

  it("4. refusals: a non-finite line throws; a total beyond a double throws; an exact total exactSum's partials cannot hold is still returned exactly", async () => {
    await reset();
    await insert([{ a: "big", debit: 1e308, credit: 0 }, { a: "big", debit: 1e308, credit: 0 }]);
    await expect(getLedgerTotals(client, C)).rejects.toThrow(/out of range/);
    expect(() => exactSum([1e308, 1e308])).toThrow();
    await reset();
    await insert([{ a: "x", debit: 1e308, credit: 0 }, { a: "x", debit: 1e308, credit: 0 }, { a: "x", debit: -1e308, credit: 0 }]);
    // exactSum refuses [1e308, 1e308, -1e308] (an intermediate partial overflows); the exact total is 1e308.
    expect(() => exactSum([1e308, 1e308, -1e308])).toThrow();
    expect((await getLedgerTotals(client, C)).get("x")).toEqual({ debit: 1e308, credit: 0 });
    await reset();
    await client.$executeRawUnsafe(`INSERT INTO journal_line (id, company_id, journal_entry_id, ledger_account_id, debit, credit, "date") VALUES ('n1', '${C}', 'je', 'nan', 'NaN', 0, now()), ('n2', '${C}', 'je', 'inf', 1, '-Infinity', now()), ('n3', '${C}', 'je', 'ok', 1, 2, now())`);
    await expect(getLedgerTotals(client, C)).rejects.toThrow(/not a finite number/);
  }, 60_000);
});
