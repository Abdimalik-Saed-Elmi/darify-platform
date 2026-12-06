/*
 * Ticket 93: what each engine answers for a NEGATED filter over an OPTIONAL field, when the field is
 * SET, an explicit NULL, or (MongoDB only) ABSENT - measured on scratch databases of the prober's own.
 * It refuses any database not named t93_*, port 27017 and the shared fixture by name.
 *
 *   DATABASE_URL=mongodb://127.0.0.1:<port>/t93_probe?replicaSet=<rs>&directConnection=true \
 *   DATABASE_URL_POSTGRES=postgresql://.../t93_<scratch> \
 *     npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/probe-not-on-nullable.ts [--report=<path>]
 *
 * The PostgreSQL scratch database is built the way a lane builds it (0001, then apply-raw-ddl.js).
 *
 * Planted rows, each tagged so the answer is a sorted list of tags:
 *   AuditLog.userName (String?):   "Alpha", "Plain", null, absent
 *   CompanyOverride (Float? percent, Int? buildings, DateTime? endsOn, String? revokedReason): set on
 *     some rows, null on others, absent on cAbsent's (MongoDB only) - see the CHECK note in plant()
 *   Company -> CompanyOverride[] (relation filters none/every/some over revokedReason), and
 *     Company.taxNumber for the to-one `is`/`isNot` from CompanyOverride:
 *       cSet (one override "x"), cNull (one override null), cMixed ("x" and null), cOther ("y"),
 *       cEmpty (no override), cAbsent (one override with revokedReason ABSENT; MongoDB only)
 *   User.utilityCompanyId (String?): the one census site's own shape (utility-company.helpers.ts),
 *     rows null and (MongoDB only) absent
 * MongoDB's rows are deleted at the end; PostgreSQL's live in a transaction that is always rolled back.
 *
 * Each shape runs as-is on MongoDB (the REFERENCE), raw on PostgreSQL (no translator) and translated
 * (the seam lib/prisma.ts applies). Verdict per shape compares MongoDB with absent-tagged rows
 * removed (null == absent, the owner's 5 Dec ruling; PostgreSQL cannot hold an absence) against the
 * translated PostgreSQL arm. `mongoNullVsAbsent` records whether MongoDB itself told the two apart.
 *
 * Exit 0 = every shape SAME but the `carried` ones (named, with reasons); 1 = some other shape
 * DIFFERENT (named); 2 = could not answer.
 */
import fs from "fs";
import path from "path";

type Arm = { tags?: string[]; error?: string };
const short = (e: unknown) =>
  String((e as Error)?.message ?? e)
    .split("\n")
    .filter(Boolean)
    .slice(-1)[0]
    .trim()
    .slice(0, 200);

const D = new Date("2026-01-01T00:00:00.000Z");
const X = "65f000000000000000000093"; // an ObjectId-shaped id no row carries

/*
 * `carried`: a shape whose difference this ticket measures and does NOT fix, with the reason. It is
 * reported, never hidden, and does not fail the exit code; every other shape must be SAME.
 */
type Shape = { model: "auditLog" | "companyOverride" | "company" | "user"; where: unknown; control?: string; carried?: string };
const LT_CARRIED = "a POSITIVE lt/lte outside any negation: MongoDB's BSON order puts null first, so null MATCHES; not a negation, listed for the owner (ticket 93)";
const SHAPES: Record<string, Shape> = {
  // field-level `not` / `notIn` over a String?
  notScalar: { model: "auditLog", where: { userName: { not: "Plain" } } },
  notEquals: { model: "auditLog", where: { userName: { not: { equals: "Plain" } } } },
  notContains: { model: "auditLog", where: { userName: { not: { contains: "P" } } } },
  notIn: { model: "auditLog", where: { userName: { notIn: ["Plain"] } } },
  notNotIn: { model: "auditLog", where: { userName: { not: { notIn: ["Plain"] } } } },
  notInsideIn: { model: "auditLog", where: { userName: { not: { in: ["Plain"] } } } },
  notGt: { model: "auditLog", where: { userName: { not: { gt: "B" } } } },
  notNot: { model: "auditLog", where: { userName: { not: { not: "Plain" } } } },
  notBesideStartsWith: { model: "auditLog", where: { userName: { not: "Plain", startsWith: "A" } } },
  notUnderOr: { model: "auditLog", where: { OR: [{ userName: { not: "Plain" } }, { action: "never" }] } },
  // where-level NOT
  NOTscalar: { model: "auditLog", where: { NOT: { userName: "Plain" } } },
  NOTcontains: { model: "auditLog", where: { NOT: { userName: { contains: "P" } } } },
  NOTinArray: { model: "auditLog", where: { NOT: [{ userName: { in: ["Plain"] } }] } },
  NOTor: { model: "auditLog", where: { NOT: { OR: [{ userName: "Plain" }, { userName: "Alpha" }] } } },
  NOTgt: { model: "auditLog", where: { NOT: { userName: { gt: "B" } } } },
  NOTnot: { model: "auditLog", where: { NOT: { userName: { not: "Plain" } } } },
  NOTnull: { model: "auditLog", where: { NOT: { userName: null } } },
  NOTnotNull: { model: "auditLog", where: { NOT: { userName: { not: null } } } },
  // controls: shapes that do not negate, or negate null itself (the "is set" shape)
  isSet: { model: "auditLog", where: { userName: { not: null } }, control: "not: null means IS NOT NULL" },
  isNull: { model: "auditLog", where: { userName: null }, control: "equals null" },
  plainIn: { model: "auditLog", where: { userName: { in: ["Plain"] } }, control: "in" },
  plainGt: { model: "auditLog", where: { userName: { gt: "B" } }, control: "gt" },
  // the ORDER operators, whose truth on a null is BSON-order dependent on MongoDB
  plainLt: { model: "auditLog", where: { userName: { lt: "Z" } }, control: "lt", carried: LT_CARRIED },
  plainLte: { model: "auditLog", where: { userName: { lte: "Z" } }, control: "lte", carried: LT_CARRIED },
  plainGte: { model: "auditLog", where: { userName: { gte: "A" } }, control: "gte" },
  notLt: { model: "auditLog", where: { userName: { not: { lt: "Z" } } } },
  NOTlt: { model: "auditLog", where: { NOT: { userName: { lt: "Z" } } } },
  NOTlte: { model: "auditLog", where: { NOT: { userName: { lte: "Z" } } } },
  NOTgte: { model: "auditLog", where: { NOT: { userName: { gte: "A" } } } },
  NOTstartsWith: { model: "auditLog", where: { NOT: { userName: { startsWith: "P" } } } },
  NOTequalsNotNull: { model: "auditLog", where: { NOT: { userName: { equals: "Plain" } } } },
  NOTand: { model: "auditLog", where: { NOT: { AND: [{ userName: { not: "Alpha" } }, { userName: { not: "Plain" } }] } } },
  NOTNOT: { model: "auditLog", where: { NOT: { NOT: { userName: "Plain" } } } },
  notInEmpty: { model: "auditLog", where: { userName: { notIn: [] } } },
  // other scalar types
  floatNot: { model: "companyOverride", where: { percent: { not: 5 } } },
  intNotIn: { model: "companyOverride", where: { buildings: { notIn: [2] } } },
  dateNot: { model: "companyOverride", where: { endsOn: { not: D } } },
  dateNOTlt: { model: "companyOverride", where: { NOT: { endsOn: { lt: new Date("2027-01-01T00:00:00.000Z") } } } },
  // relation filters over a nullable child field
  noneEq: { model: "company", where: { overrides: { none: { revokedReason: "x" } } } },
  noneNot: { model: "company", where: { overrides: { none: { revokedReason: { not: "x" } } } } },
  everyEq: { model: "company", where: { overrides: { every: { revokedReason: "x" } } } },
  everyNot: { model: "company", where: { overrides: { every: { revokedReason: { not: "x" } } } } },
  someNot: { model: "company", where: { overrides: { some: { revokedReason: { not: "x" } } } } },
  isNotEq: { model: "companyOverride", where: { company: { isNot: { taxNumber: "x" } } } },
  isNotNot: { model: "companyOverride", where: { company: { is: { taxNumber: { not: "x" } } } } },
  dateLt: { model: "companyOverride", where: { endsOn: { lt: new Date("2027-01-01T00:00:00.000Z") } }, control: "lt on a date", carried: LT_CARRIED },
  dateGte: { model: "companyOverride", where: { endsOn: { gte: new Date("2020-01-01T00:00:00.000Z") } }, control: "gte on a date" },
  dateNotLt: { model: "companyOverride", where: { endsOn: { not: { lt: new Date("2027-01-01T00:00:00.000Z") } } } },
  floatNOTgt: { model: "companyOverride", where: { NOT: { percent: { gt: 1 } } } },
  floatNOTlt: { model: "companyOverride", where: { NOT: { percent: { lt: 10 } } } },
  // negation contexts around the relation operators
  NOTsome: { model: "company", where: { NOT: { overrides: { some: { revokedReason: "x" } } } } },
  NOTeveryNot: {
    model: "company",
    where: { NOT: { overrides: { every: { revokedReason: { not: "x" } } } } },
    carried:
      "MongoDB's connector answers NOT{every{c}} as every{NOT c} (it returns the EMPTY company and drops the mixed one), which is not a null question; no source site writes NOT around every",
  },
  everyNOT: { model: "company", where: { overrides: { every: { NOT: { revokedReason: "x" } } } } },
  noneNOT: { model: "company", where: { overrides: { none: { NOT: { revokedReason: "x" } } } } },
  NOTis: { model: "companyOverride", where: { NOT: { company: { is: { taxNumber: "x" } } } } },
  isNotNotIn: { model: "companyOverride", where: { company: { isNot: { taxNumber: { notIn: ["x"] } } } } },
  noneLt: {
    model: "company",
    where: { overrides: { none: { endsOn: { lt: new Date("2027-01-01T00:00:00.000Z") } } } },
    carried: "a positive lt under none (an EXISTS, so not a negation context): MongoDB's null matches lt, so it is the lt owner question again; no source site writes it",
  },
  // PR #80 review: `undefined` is Prisma's "no filter" and must stay one (the report's JSON drops the key)
  undefNOT: { model: "auditLog", where: { NOT: { userName: undefined } }, control: "NOT {userName: undefined}" },
  undefNOTequals: { model: "auditLog", where: { NOT: { userName: { equals: undefined } } }, control: "NOT {userName: {equals: undefined}}" },
  undefNot: { model: "auditLog", where: { userName: { not: undefined } }, control: "{userName: {not: undefined}}" },
  undefEvery: { model: "company", where: { overrides: { every: { revokedReason: undefined } } }, control: "every {revokedReason: undefined}" },
  undefIsNot: { model: "companyOverride", where: { company: { isNot: { taxNumber: undefined } } }, control: "isNot {taxNumber: undefined}" },
  // the census's one at-risk site, utility-company.helpers.ts listAssignableUtilityAdmins
  siteUtilityAdmins: {
    model: "user",
    where: { role: "UTILITY_ADMIN", isDeleted: false, NOT: { OR: [{ utilityCompanyId: X }, { utilityCompanyIds: { has: X } }] } },
  },
};

async function main() {
  const report = process.argv.find((a) => a.startsWith("--report="))?.slice("--report=".length);
  const murl = process.env.DATABASE_URL ?? "";
  const purl = process.env.DATABASE_URL_POSTGRES ?? "";
  const mdb = murl.split("/").pop()?.split("?")[0] ?? "";
  const pdb = purl.split("/").pop()?.split("?")[0] ?? "";
  if (!/^t93_/.test(mdb) || !/^t93_/.test(pdb) || /:27017\b/.test(murl) || /sukaan_b23_test/.test(murl + purl)) {
    console.log(`CANNOT-ANSWER: both databases must be t93_* scratch databases off port 27017 (mongo=${mdb} pg=${pdb})`);
    process.exit(2);
  }
  const PG = require(path.join(__dirname, "..", "..", "node_modules", ".prisma", "client-postgres"));
  const MG = require("@prisma/client");
  const { buildTranslator } = await import("../../src/lib/postgres-translated-fields");
  const t = buildTranslator(PG.Prisma.dmmf.datamodel.models, MG.Prisma.dmmf.datamodel.models);
  const mongo = new MG.PrismaClient({ datasources: { db: { url: murl } } });
  const pg = new PG.PrismaClient({ datasources: { db: { url: purl } } });

  const COMPANIES: [string, (string | null | undefined)[]][] = [
    ["cSet", ["x"]],
    ["cNull", [null]],
    ["cMixed", ["x", null]],
    ["cOther", ["y"]],
    ["cEmpty", []],
    ["cAbsent", [undefined]],
  ];
  const TAX: Record<string, string | null | undefined> = { cSet: "x", cNull: null, cMixed: "x", cOther: "y", cEmpty: null, cAbsent: undefined };

  /** Plant every row through `db`; `absent` rows only when the engine can hold an absence. */
  async function plant(db: any, engine: "mongo" | "pg") {
    const withAbsent = engine === "mongo";
    for (const [tag, v] of [["Alpha", "Alpha"], ["Plain", "Plain"], ["null", null], ["absent", undefined]] as const) {
      if (v === undefined && !withAbsent) continue;
      const data: Record<string, unknown> = { action: tag, entityType: "t93" };
      if (v !== undefined) data.userName = v;
      await db.auditLog.create({ data });
    }
    const ids: Record<string, string> = {};
    for (const [tag, reasons] of COMPANIES) {
      if (tag === "cAbsent" && !withAbsent) continue;
      const cdata: Record<string, unknown> = { name: tag, phone: "0", email: `${tag}@t93.invalid`, country: "SO", city: "t93", currency: "USD", timezone: "UTC" };
      if (TAX[tag] !== undefined) cdata.taxNumber = TAX[tag];
      const c = await db.company.create({ data: cdata, select: { id: true } });
      ids[tag] = c.id;
      let i = 0;
      for (const r of reasons) {
        /*
         * company_override_kind_agrees_with_value (PostgreSQL CHECK): exactly one of amount / percent /
         * buildings is set, by kind. So cSet's override is DISCOUNT_PERCENT (percent 5), cNull's is
         * EXTRA_BUILDINGS (buildings 3), every other is DISCOUNT_AMOUNT (amount 1); the unused two are
         * explicit nulls, and ABSENT on cAbsent's (MongoDB only). endsOn: D on cSet, null elsewhere,
         * absent on cAbsent.
         */
        const kind = tag === "cSet" && i === 0 ? "DISCOUNT_PERCENT" : tag === "cNull" ? "EXTRA_BUILDINGS" : "DISCOUNT_AMOUNT";
        const odata: Record<string, unknown> = { companyId: c.id, kind, startsOn: D, reason: `${tag}-${i++}` };
        if (r !== undefined) odata.revokedReason = r;
        const absentAll = tag === "cAbsent";
        if (!absentAll) {
          Object.assign(odata, { amount: null, percent: null, buildings: null, endsOn: tag === "cSet" ? D : null });
        }
        if (kind === "DISCOUNT_PERCENT") odata.percent = 5;
        else if (kind === "EXTRA_BUILDINGS") odata.buildings = 3;
        else odata.amount = 1;
        await db.companyOverride.create({ data: odata });
      }
    }
    for (const [tag, v] of [["uNull", null], ["uAbsent", undefined]] as const) {
      if (v === undefined && !withAbsent) continue;
      const data: Record<string, unknown> = { email: `${tag}@t93.invalid`, password: "x", name: tag, role: "UTILITY_ADMIN" };
      if (v !== undefined) data.utilityCompanyId = v;
      await db.user.create({ data });
    }
    return ids;
  }

  async function unplantMongo() {
    await mongo.auditLog.deleteMany({ where: { entityType: "t93" } });
    await mongo.companyOverride.deleteMany({ where: { company: { city: "t93" } } });
    await mongo.company.deleteMany({ where: { city: "t93" } });
    await mongo.user.deleteMany({ where: { email: { endsWith: "@t93.invalid" } } });
  }

  const SCOPE: Record<Shape["model"], unknown> = {
    auditLog: { entityType: "t93" },
    companyOverride: { company: { city: "t93" } },
    company: { city: "t93" },
    user: { email: { endsWith: "@t93.invalid" } },
  };
  const TAG_SELECT: Record<Shape["model"], unknown> = {
    auditLog: { action: true },
    companyOverride: { reason: true },
    company: { name: true },
    user: { name: true },
  };
  const tagOf = (model: Shape["model"], r: any) => (model === "auditLog" ? r.action : model === "companyOverride" ? r.reason : r.name);
  const MODEL_NAME: Record<Shape["model"], string> = { auditLog: "AuditLog", companyOverride: "CompanyOverride", company: "Company", user: "User" };
  // A tag carries an absence when its row (or, for a relation, the row it is judged through) is absent-only on MongoDB.
  const isAbsentTag = (tag: string) => /absent|cAbsent/i.test(tag);

  await unplantMongo();
  await plant(mongo, "mongo");
  const absentPlanted = (await mongo.$runCommandRaw({ count: "AuditLog", query: { entityType: "t93", userName: { $exists: false } } })) as { n: number };

  const out: Record<string, any> = {};
  const SENTINEL = new Error("rollback");
  try {
    await pg.$transaction(
      async (tx: any) => {
        await plant(tx, "pg");
        for (const [k, s] of Object.entries(SHAPES)) {
          const run = async (client: any, where: unknown): Promise<Arm> => {
            try {
              const rows = await client[s.model].findMany({ where: { AND: [SCOPE[s.model], where] }, select: TAG_SELECT[s.model] });
              return { tags: rows.map((r: any) => tagOf(s.model, r)).sort() };
            } catch (e) {
              return { error: short(e) };
            }
          };
          const m = await run(mongo, s.where);
          const raw = s.model === "user" ? { error: "not run raw: utilityCompanyIds is a join table on PostgreSQL and needs the seam" } : await run(tx, s.where);
          let tr: Arm;
          let translatedWhere: unknown;
          try {
            translatedWhere = (t.args(MODEL_NAME[s.model], "findMany", { where: { AND: [SCOPE[s.model], s.where] } }) as { where: unknown }).where;
            const rows = await tx[s.model].findMany({ where: translatedWhere, select: TAG_SELECT[s.model] });
            tr = { tags: rows.map((r: any) => tagOf(s.model, r)).sort() };
          } catch (e) {
            tr = { error: short(e) };
          }
          const mNoAbsent = m.tags?.filter((x) => !isAbsentTag(x));
          const absentRows = (m.tags ?? []).filter(isAbsentTag);
          // MongoDB tells null from absent when exactly one of the pair (null row, absent row) is returned
          const pairs: [string, string][] = s.model === "auditLog" ? [["null", "absent"]] : s.model === "user" ? [["uNull", "uAbsent"]] : s.model === "company" ? [["cNull", "cAbsent"]] : [];
          const nullVsAbsent = m.tags ? pairs.some(([n, a]) => m.tags!.includes(n) !== m.tags!.includes(a)) : null;
          const verdict =
            m.tags && tr.tags ? (JSON.stringify(mNoAbsent) === JSON.stringify(tr.tags) ? "SAME" : "DIFFERENT") : !m.tags && !tr.tags ? "BOTH-REFUSE" : m.tags ? "PG-REFUSES" : "PG-ANSWERS-WHAT-MONGO-REFUSES";
          out[k] = {
            where: s.where,
            ...(s.control ? { control: s.control } : {}),
            ...(s.carried ? { carried: s.carried } : {}),
            mongo: m,
            mongoAbsentRowsReturned: absentRows,
            mongoNullVsAbsent: nullVsAbsent,
            pgRaw: raw,
            pgTranslated: tr,
            verdict,
          };
        }
        throw SENTINEL;
      },
      { timeout: 120000 },
    );
  } catch (e) {
    if (e !== SENTINEL) throw e;
  }
  await unplantMongo();
  const pgLeft = await pg.auditLog.count({ where: { entityType: "t93" } });
  await mongo.$disconnect();
  await pg.$disconnect();
  const bad = Object.entries(out).filter(([, v]) => v.verdict !== "SAME" && v.verdict !== "BOTH-REFUSE" && !v.carried);
  const carried = Object.entries(out).filter(([, v]) => v.verdict !== "SAME" && v.carried);
  const result = {
    probe: "probe-not-on-nullable.ts",
    mongo: { database: mdb, absentAuditRowsPlanted: absentPlanted.n },
    postgres: { database: pdb, rowsLeftAfterRollback: pgLeft },
    differing: bad.map(([k]) => k),
    carriedDiffering: carried.map(([k]) => k),
    mongoTellsNullFromAbsent: Object.entries(out).filter(([, v]) => v.mongoNullVsAbsent).map(([k]) => k),
    shapes: out,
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
