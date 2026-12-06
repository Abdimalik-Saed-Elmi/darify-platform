/*
 * Ticket 87: what each engine, and the translator, actually DO with an insensitive mode and a
 * field-level `not`, measured on scratch databases of the prober's own (never a lane's, never the
 * shared fixture: the probe refuses any database not named t87_* and port 27017).
 *
 *   DATABASE_URL=mongodb://127.0.0.1:<port>/t87_probe?replicaSet=<rs> \
 *   DATABASE_URL_POSTGRES=postgresql://.../t87_<scratch> \
 *     npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/probe-nested-not-mode.ts [--report=<path>]
 *
 * The PostgreSQL scratch database must be built the way a lane builds it (0001, then
 * apply-raw-ddl.js), so audit_log.user_name collates "C" and audit_log.user_name_folded is the
 * GENERATED companion. AuditLog is the probe's model because userName is the one companion-bearing
 * source that is OPTIONAL on both engines, so the null/absent rows are part of the answer.
 *
 * Five rows are planted on each engine: "\u00d6m Store", "\u00f6m store", "Plain", an explicit null and
 * (MongoDB only; PostgreSQL has no absence) a missing userName. MongoDB's rows are deleted at the
 * end; PostgreSQL's live inside a transaction that is always rolled back. Each shape is run as-is on
 * MongoDB (the reference), raw on PostgreSQL (no translator), and translated on PostgreSQL.
 *
 * Exit 0 = for every ticket-87 shape (the controls are reported, not judged), translated PostgreSQL returns MongoDB's rows (with null == absent, the
 * owner's 5 Dec ruling) or BOTH refuse; 1 = some shape differs (named); 2 = could not answer.
 */
import fs from "fs";
import path from "path";

type Arm = { where?: unknown; ids?: string[]; refused?: string; engineError?: string };
const short = (e: unknown) =>
  String((e as Error)?.message ?? e)
    .split("\n")
    .filter(Boolean)
    .slice(-1)[0]
    .trim()
    .slice(0, 200);

const SHAPES: Record<string, unknown> = {
  topLevelContains: { userName: { contains: "\u00d6", mode: "insensitive" } },
  modeInsideNot: { userName: { not: { contains: "\u00d6", mode: "insensitive" } } },
  outerModeNotContains: { userName: { mode: "insensitive", not: { contains: "\u00d6" } } },
  outerModeNotString: { userName: { mode: "insensitive", not: "\u00d6M STORE" } },
  outerModeNotEquals: { userName: { mode: "insensitive", not: { equals: "\u00d6M STORE" } } },
  outerModeNotStartsWith: { userName: { mode: "insensitive", not: { startsWith: "\u00f6m s" } } },
  outerModeNotNotContains: { userName: { mode: "insensitive", not: { not: { contains: "\u00d6" } } } },
  outerModeContainsAndNot: { userName: { mode: "insensitive", contains: "m", not: { contains: "\u00d6" } } },
  outerModeNotIn: { userName: { mode: "insensitive", not: { in: ["\u00d6M STORE"] } } },
};
/*
 * CONTROLS, outside ticket 87's verdict: a plain case-sensitive `not` with no `mode`, which the
 * seam passes through untouched. They measure the null side of `not` on its own, so a difference
 * in the insensitive shapes above can be told apart from one every `not` has.
 */
const CONTROLS = new Set(["controlNotString", "controlNotContains"]);
SHAPES.controlNotString = { userName: { not: "Plain" } };
SHAPES.controlNotContains = { userName: { not: { contains: "m" } } };
const ROWS: [string, string | null | undefined][] = [
  ["upper", "\u00d6m Store"],
  ["lower", "\u00f6m store"],
  ["plain", "Plain"],
  ["null", null],
  ["absent", undefined],
];

async function main() {
  const report = process.argv.find((a) => a.startsWith("--report="))?.slice("--report=".length);
  const murl = process.env.DATABASE_URL ?? "";
  const purl = process.env.DATABASE_URL_POSTGRES ?? "";
  const mdb = murl.split("/").pop()?.split("?")[0] ?? "";
  const pdb = purl.split("/").pop()?.split("?")[0] ?? "";
  if (!/^t87_/.test(mdb) || !/^t87_/.test(pdb) || /:27017\b/.test(murl) || /sukaan_b23_test/.test(murl)) {
    console.log(`CANNOT-ANSWER: both databases must be t87_* scratch databases off port 27017 (mongo=${mdb} pg=${pdb})`);
    process.exit(2);
  }
  const PG = require(path.join(__dirname, "..", "..", "node_modules", ".prisma", "client-postgres"));
  const MG = require("@prisma/client");
  const { buildTranslator } = await import("../../src/lib/postgres-translated-fields");
  const t = buildTranslator(PG.Prisma.dmmf.datamodel.models, MG.Prisma.dmmf.datamodel.models);
  const mongo = new MG.PrismaClient({ datasources: { db: { url: murl } } });
  const pg = new PG.PrismaClient({ datasources: { db: { url: purl } } });

  // MongoDB: tag each row through `action`, the one required string with no other meaning here.
  await mongo.auditLog.deleteMany({ where: { entityType: "t87" } });
  for (const [tag, v] of ROWS) {
    const data: Record<string, unknown> = { action: tag, entityType: "t87" };
    if (v !== undefined) data.userName = v;
    await mongo.auditLog.create({ data });
  }
  const missing = await mongo.$runCommandRaw({ count: "AuditLog", query: { entityType: "t87", userName: { $exists: false } } });
  const out: Record<string, { mongo: Arm; pgRaw: Arm; pgTranslated: Arm; verdict: string }> = {};
  const SENTINEL = new Error("rollback");
  try {
    await pg.$transaction(async (tx: any) => {
      for (const [tag, v] of ROWS) if (v !== undefined) await tx.auditLog.create({ data: { action: tag, entityType: "t87", userName: v } });
      for (const [k, w] of Object.entries(SHAPES)) {
        const run = async (client: any, where: unknown): Promise<Arm> => {
          try {
            const rows = await client.auditLog.findMany({ where: { AND: [{ entityType: "t87" }, where] }, select: { action: true } });
            return { where, ids: rows.map((r: { action: string }) => r.action).sort() };
          } catch (e) {
            return { where, engineError: short(e) };
          }
        };
        const m = await run(mongo, w);
        const raw = await run(tx, w);
        let tr: Arm;
        try {
          const a = t.args("AuditLog", "findMany", { where: w }) as { where: unknown };
          tr = await run(tx, a.where);
        } catch (e) {
          tr = { where: w, refused: short(e) };
        }
        // null == absent (owner ruling, 5 Dec): PostgreSQL has no absent row, so drop it from Mongo's set.
        const mIds = m.ids?.filter((x) => x !== "absent");
        const verdict =
          m.ids && tr.ids
            ? JSON.stringify(mIds) === JSON.stringify(tr.ids)
              ? "SAME"
              : "DIFFERENT"
            : !m.ids && !tr.ids
              ? "BOTH-REFUSE"
              : m.ids
                ? "PG-REFUSES-WHAT-MONGO-ANSWERS"
                : "PG-ANSWERS-WHAT-MONGO-REFUSES";
        out[k] = { mongo: m, pgRaw: raw, pgTranslated: tr, verdict };
      }
      throw SENTINEL;
    });
  } catch (e) {
    if (e !== SENTINEL) throw e;
  }
  await mongo.auditLog.deleteMany({ where: { entityType: "t87" } });
  const pgLeft = await pg.auditLog.count({ where: { entityType: "t87" } });
  await mongo.$disconnect();
  await pg.$disconnect();
  const bad = Object.entries(out).filter(([k, v]) => !CONTROLS.has(k) && (v.verdict === "DIFFERENT" || v.verdict.startsWith("PG-ANSWERS")));
  const result = {
    probe: "probe-nested-not-mode.ts",
    mongo: { database: mdb, absentRowsPlanted: (missing as { n: number }).n },
    postgres: { database: pdb, rowsLeftAfterRollback: pgLeft },
    shapes: out,
    differing: bad.map(([k]) => k),
    controls: Object.fromEntries([...CONTROLS].map((k) => [k, out[k]?.verdict])),
    exit: bad.length ? 1 : 0,
  };
  const json = JSON.stringify(result, null, 2);
  if (report) fs.writeFileSync(report, json + "\n");
  console.log(json);
  process.exit(result.exit);
}
main().catch((e) => {
  console.log("CANNOT-ANSWER: " + String(e?.message ?? e));
  process.exit(2);
});
