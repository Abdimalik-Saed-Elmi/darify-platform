/**
 * TICKET 94 - the measurements behind the choice of how PostgreSQL totals journal lines.
 *
 * On a scratch PostgreSQL database (its own schema, created and dropped here; nothing else touched):
 *
 *  A. THE CAST. Is `float8::numeric` the exact value of the double? Every double in the sample is
 *     compared with its exact binary value (computed here with BigInt).
 *  B. THE CANDIDATE SUMS against exactSum, per group, bit for bit:
 *       decimal15  SUM(x::numeric)::float8          (the cast PostgreSQL applies)
 *       shortest   SUM(x::text::numeric)::float8    (the shortest round-trip decimal of each double)
 *       float8     SUM(x)                           (what Prisma's groupBy emits; order-dependent)
 *       bits       the statement getLedgerTotals now runs (exact binary decomposition)
 *     on random cent groups (the sizes MongoDB missed on in ticket 92) and adversarial groups.
 *  C. THE COST. N lines over A accounts in one company: ticket 92's read (findMany + exactSum)
 *     against the statement, rows crossed and wall time, median of 5.
 *  D. CENTS. Are the stored amounts exact cents (x == round(x, 2))? Read-only, on a lane database
 *     if --lane-url is given.
 *
 * Usage (from apps/api):
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/measure-94-ledger-totals-in-sql.ts \
 *     --url=postgresql://USER:PASS@localhost:5432/<scratch db> --out=<file.json> [--lines=500000] [--lane-url=...]
 * Exit 0 = measured (the numbers are the answer, not a verdict); 2 = could not measure.
 */
import fs from "fs";
import path from "path";
import { exactSum } from "../../src/utils/exact-sum";

const arg = (k: string, d?: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const URL_ = arg("url");
const OUT = arg("out");
const N = Number(arg("lines", "500000"));
const LANE = arg("lane-url");
if (!URL_ || !OUT) {
  console.error("usage: --url=<scratch postgres url> --out=<file.json> [--lines=N] [--lane-url=<lane db url>]");
  process.exit(2);
}
const SCHEMA = `t94_measure_${process.pid}`;
const API = path.resolve(__dirname, "..", "..");

type Client = {
  $executeRawUnsafe: (q: string, ...v: unknown[]) => Promise<number>;
  $queryRawUnsafe: <T>(q: string, ...v: unknown[]) => Promise<T>;
  $disconnect: () => Promise<void>;
  journalLine: { findMany: (a: unknown) => Promise<{ ledgerAccountId: string; debit: number; credit: number }[]> };
};

/** The exact value of a finite double as a decimal string (BigInt arithmetic). */
function exactDecimal(x: number): string {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, x);
  const b = dv.getBigUint64(0);
  const neg = b >> 63n === 1n;
  const eRaw = Number((b >> 52n) & 2047n);
  let m = b & ((1n << 52n) - 1n);
  if (eRaw > 0) m |= 1n << 52n;
  const e = eRaw === 0 ? -1074 : eRaw - 1075;
  let s: string;
  if (m === 0n) s = "0";
  else if (e >= 0) s = (m << BigInt(e)).toString();
  else {
    const digits = (m * 5n ** BigInt(-e)).toString().padStart(-e + 1, "0");
    const int = digits.slice(0, digits.length + e);
    const frac = digits.slice(digits.length + e).replace(/0+$/, "");
    s = frac ? `${int}.${frac}` : int;
  }
  return (neg && m !== 0n ? "-" : "") + s;
}
const text = (x: number) => (Object.is(x, -0) ? "-0" : String(x));
const bitsHex = (x: number) => {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, x);
  return dv.getBigUint64(0).toString(16).padStart(16, "0");
};

let state = 0x2545f491;
const rnd = () => {
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  return (state >>> 0) / 4294967296;
};
const cents = (max: number) => Math.round(rnd() * max) / 100;

async function main() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pg = require(path.join(API, "node_modules", ".prisma", "client-postgres")) as { PrismaClient: new (o: unknown) => Client };
  const admin = new pg.PrismaClient({ datasources: { db: { url: URL_ } } });
  await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${SCHEMA}"`);
  const ddl = fs.readFileSync(path.join(API, "prisma", "migrations-postgres", "0001_prisma_baseline.sql"), "utf8");
  const table = /CREATE TABLE "journal_line" \([\s\S]*?\n\);/.exec(ddl)![0];
  await admin.$executeRawUnsafe(table.replace('CREATE TABLE "journal_line"', `CREATE TABLE "${SCHEMA}"."journal_line"`));
  await admin.$executeRawUnsafe(`CREATE INDEX ON "${SCHEMA}"."journal_line" (company_id, ledger_account_id, "date")`);
  const version = (await admin.$queryRawUnsafe<{ v: string }[]>(`SELECT version() AS v`))[0].v;
  await admin.$disconnect();
  const sep = URL_!.includes("?") ? "&" : "?";
  const db = new pg.PrismaClient({ datasources: { db: { url: `${URL_}${sep}schema=${SCHEMA}` } } });
  process.env.SUKAAN_DB = "postgres";
  process.env.DATABASE_URL_POSTGRES = URL_;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getLedgerTotals } = require("../../src/services/books/books.service") as {
    getLedgerTotals: (db: unknown, c: string, o?: object) => Promise<Map<string, { debit: number; credit: number }>>;
  };
  const report: Record<string, unknown> = { ticket: 94, postgres: version, schema: SCHEMA };
  try {
    // ---------------------------------------------------------------- A. the cast
    const sample: number[] = [0.1, 0.2, 0.3, 0.30000000000000004, 1e16 + 2, 2 ** 53 + 2, 32611.459999999992, 5253.999999999999, 123456.78000000001, 1.0000000000000002, 5e-324, 2.2250738585072014e-308, 1.7976931348623157e308];
    for (let i = 0; i < 2000; i++) sample.push(cents(1e9));
    for (let i = 0; i < 2000; i++) sample.push((rnd() - 0.5) * 2 ** Math.floor(rnd() * 120 - 60));
    const castRows = await db.$queryRawUnsafe<{ i: number; c: string; t: string }[]>(
      `SELECT ord::int AS i, (x::float8)::numeric::text AS c, (x::float8)::text::numeric::text AS t FROM unnest($1::text[]) WITH ORDINALITY AS u(x, ord)`,
      sample.map(text),
    );
    const norm = (s: string) => (s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s);
    let castExact = 0;
    let shortestExact = 0;
    const castExamples: { x: string; exact: string; cast: string }[] = [];
    for (const r of castRows) {
      const x = sample[r.i - 1];
      const ex = exactDecimal(x);
      if (norm(r.c) === ex) castExact++;
      else if (castExamples.length < 6) castExamples.push({ x: text(x), exact: ex.length > 60 ? ex.slice(0, 60) + "..." : ex, cast: r.c });
      if (norm(r.t) === ex) shortestExact++;
    }
    const centsSample = sample.slice(13, 2013);
    const centsCastExact = castRows.filter((r) => r.i > 13 && r.i <= 2013 && norm(r.c) === exactDecimal(sample[r.i - 1])).length;
    report.A_cast = {
      question: "is float8::numeric the exact value of the double?",
      doubles: sample.length,
      castEqualsExactBinaryValue: castExact,
      shortestTextEqualsExactBinaryValue: shortestExact,
      centsDoubles: centsSample.length,
      centsCastEqualsExactBinaryValue: centsCastExact,
      examples: castExamples,
    };

    // ---------------------------------------------------------------- B. the candidate sums
    const groups: { kind: string; xs: number[] }[] = [];
    for (const size of [2, 3, 5, 10, 50, 200]) for (let g = 0; g < 300; g++) groups.push({ kind: `cents-${size}`, xs: Array.from({ length: size }, () => (rnd() < 0.15 ? -1 : 1) * cents(1e7)) });
    const adv = [[0.1, 0.2], [0.1, 0.2, 0.3], Array(10).fill(0.1), [1e16, 1, 1], [2 ** 53, 1, 1], [1e16 + 2, -1e16, 0.01], [1, 2 ** -53, 2 ** -1000], [1e100, 1, -1e100], [999999999999.99, 0.01], [108.14, -5.31, 128.3], [-21.92, -10.74, 47.44]];
    for (const xs of adv) groups.push({ kind: "adversarial", xs });
    await db.$executeRawUnsafe(`TRUNCATE journal_line`);
    const lines: { a: string; x: number }[] = [];
    groups.forEach((g, i) => g.xs.forEach((x) => lines.push({ a: `g${i}`, x })));
    await db.$executeRawUnsafe(
      `INSERT INTO journal_line (id, company_id, journal_entry_id, ledger_account_id, debit, credit, "date")
       SELECT 'l' || ord, 'c', 'je', a, x::float8, 0, '2026-01-01' FROM unnest($1::text[], $2::text[]) WITH ORDINALITY AS u(a, x, ord)`,
      lines.map((l) => l.a),
      lines.map((l) => text(l.x)),
    );
    const cand = await db.$queryRawUnsafe<{ a: string; d15: string; sh: string; f8: string }[]>(
      `SELECT ledger_account_id AS a,
              encode(float8send(SUM(debit::numeric)::float8), 'hex') AS d15,
              encode(float8send(SUM(debit::text::numeric)::float8), 'hex') AS sh,
              encode(float8send(SUM(debit)), 'hex') AS f8
       FROM journal_line GROUP BY 1`,
    );
    const bits = await getLedgerTotals(db, "c");
    const byKind: Record<string, { groups: number; decimal15: number; shortest: number; float8: number; bits: number }> = {};
    const advOut: { xs: number[]; exactSum: number; decimal15: number; shortest: number; bits: number }[] = [];
    const fromHex = (h: string) => new DataView(Uint8Array.from(h.match(/../g)!.map((p) => parseInt(p, 16))).buffer).getFloat64(0);
    for (const r of cand) {
      const g = groups[Number(r.a.slice(1))];
      const want = bitsHex(exactSum(g.xs));
      const k = (byKind[g.kind] ??= { groups: 0, decimal15: 0, shortest: 0, float8: 0, bits: 0 });
      k.groups++;
      if (r.d15 === want) k.decimal15++;
      if (r.sh === want) k.shortest++;
      if (r.f8 === want) k.float8++;
      if (bitsHex(bits.get(r.a)!.debit) === want) k.bits++;
      if (g.kind === "adversarial") advOut.push({ xs: g.xs, exactSum: exactSum(g.xs), decimal15: fromHex(r.d15), shortest: fromHex(r.sh), bits: bits.get(r.a)!.debit });
    }
    report.B_candidateSums = { note: "counts are groups whose total equals exactSum bit for bit", byKind, adversarial: advOut };

    // ---------------------------------------------------------------- C. the cost
    await db.$executeRawUnsafe(`TRUNCATE journal_line`);
    const ACCOUNTS = 60;
    for (let i = 0; i < N; i += 50_000) {
      const n = Math.min(50_000, N - i);
      await db.$executeRawUnsafe(
        `INSERT INTO journal_line (id, company_id, journal_entry_id, ledger_account_id, debit, credit, "date")
         SELECT 'c' || ($1::int + g), 'cost', 'je', 'acct-' || (g % ${ACCOUNTS}), round((random() * 100000)::numeric, 2)::float8, round((random() * 100000)::numeric, 2)::float8,
                timestamp '2020-01-01' + (g % 2000) * interval '1 day'
         FROM generate_series(1, $2::int) AS g`,
        i,
        n,
      );
    }
    await db.$executeRawUnsafe(`ANALYZE journal_line`);
    let rows = 0;
    const counting = new Proxy(db as object, {
      get(t, k, r) {
        const v = Reflect.get(t, k, r);
        if (k === "$queryRawUnsafe") return async (...a: unknown[]) => { const out = await (v as (...a: unknown[]) => Promise<unknown[]>).apply(t, a); rows += out.length; return out; };
        return typeof v === "function" ? v.bind(t) : v;
      },
    });
    const time = async (f: () => Promise<unknown>) => {
      const ms: number[] = [];
      for (let i = 0; i < 5; i++) { const t0 = performance.now(); await f(); ms.push(performance.now() - t0); }
      return Math.round(ms.sort((a, b) => a - b)[2]);
    };
    const ticket92 = async () => {
      const ls = await db.journalLine.findMany({ where: { companyId: "cost", bookRef: null }, select: { ledgerAccountId: true, debit: true, credit: true } });
      const by = new Map<string, { d: number[]; c: number[] }>();
      for (const l of ls) { const t = by.get(l.ledgerAccountId) ?? { d: [], c: [] }; t.d.push(l.debit); t.c.push(l.credit); by.set(l.ledgerAccountId, t); }
      return { rows: ls.length, totals: new Map([...by].map(([a, t]) => [a, { debit: exactSum(t.d), credit: exactSum(t.c) }])) };
    };
    const old = await ticket92();
    rows = 0;
    const neu = await getLedgerTotals(counting, "cost");
    const newRows = rows;
    let agree = 0;
    for (const [a, t] of old.totals) if (Object.is(neu.get(a)?.debit, t.debit) && Object.is(neu.get(a)?.credit, t.credit)) agree++;
    report.C_cost = {
      lines: N,
      accounts: ACCOUNTS,
      ticket92: { rowsCrossed: old.rows, medianMs: await time(ticket92) },
      ticket94: { rowsCrossed: newRows, medianMs: await time(() => getLedgerTotals(db, "cost")) },
      ticket94AsOfOneYear: { medianMs: await time(() => getLedgerTotals(db, "cost", { asOf: new Date("2020-12-31T00:00:00.000Z") })) },
      accountsWhereBothAgreeBitForBit: agree,
    };

    // ---------------------------------------------------------------- D. cents, read-only
    if (LANE) {
      const lane = new pg.PrismaClient({ datasources: { db: { url: LANE } } });
      try {
        const r = await lane.$queryRawUnsafe<{ lines: bigint; debit_not_cents: bigint; credit_not_cents: bigint }[]>(
          `SELECT count(*) AS lines,
                  count(*) FILTER (WHERE debit <> round(debit::numeric, 2)::float8) AS debit_not_cents,
                  count(*) FILTER (WHERE credit <> round(credit::numeric, 2)::float8) AS credit_not_cents
           FROM journal_line`,
        );
        report.D_cents = { db: LANE.replace(/\/\/[^@]*@/, "//***@"), ...Object.fromEntries(Object.entries(r[0]).map(([k, v]) => [k, Number(v)])) };
      } finally {
        await lane.$disconnect();
      }
    }
  } finally {
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await db.$disconnect();
  }
  fs.writeFileSync(OUT!, JSON.stringify(report, null, 2) + String.fromCharCode(10));
  console.log(`measured; written to ${OUT}`);
}
main().catch((e) => {
  console.error(e);
  process.exit(2);
});
