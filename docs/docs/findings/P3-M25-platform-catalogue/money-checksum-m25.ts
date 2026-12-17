/*
 * #204 (P3 M25) - THE MONEY CHECKSUM, PER TABLE, ON BOTH ARMS, from #202's one map
 * (apps/api/scripts/p2/write-comparator/money-checksum.ts: MONEY_CHECKSUM_TABLES, moneyChecksumSql, moneyChecksumLine,
 * checksumOfLines). Run from a tree's apps/api:
 *
 *   npx ts-node --transpile-only -P tsconfig.json <this file> --pg=<postgresql url> --mongo=<mongodb url> --out=<file.json>
 *
 * MONEY (the map's tables this slice writes or reads): each line is the map's columns as each database's own text,
 * prefixed by a key in names (never ids, ADR-055) so a price is tied to its owner:
 *   SubscriptionPlan          name, is_deleted
 *   SubscriptionPlanVersion   the plan's name, the version number
 *   PromoCode                 code, is_deleted                      (discountValue with its discountType - SPLIT)
 *   PromoCodeUsage            the code                              (the fixture holds none; no route here writes one)
 * The PostgreSQL side is moneyChecksumSql, computed INSIDE PostgreSQL; the MongoDB side moneyChecksumLine over the
 * documents as the driver reads them.
 * STATE that decides money without being a money column (lines built here, the same way on both arms):
 *   SubscriptionPlanFeature   the plan's name, key, type, value
 *   CompanyMembership         the Company's name, the plan's name, the pinned version's number, status, start, end (ms)
 *   PromoCodeCompanies        the code, is_deleted, the Company names on its list, sorted (the join table on PostgreSQL)
 * The file holds every table's `<sha256> <rows>` per arm, and as `postgres` / `mongo` one sha256 over the lines
 * "<table> <checksum>" (what ruled-writes.ts reads). The exit code is 0 when every table agrees, 1 when one does not.
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { MONEY_CHECKSUM_TABLES, checksumOfLines, moneyChecksumLine, moneyChecksumSql } from "../../../../apps/api/scripts/p2/write-comparator/money-checksum";

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? "";
const API = process.cwd();
const req = createRequire(path.join(API, "package.json"));
const { MongoClient } = req("mongodb") as typeof import("mongodb");
const PG = req(path.join(API, "node_modules", ".prisma", "client-postgres")) as { PrismaClient: new (o: unknown) => { $queryRawUnsafe: <T>(q: string) => Promise<T>; $disconnect: () => Promise<void> } };
const crypto = req("crypto") as typeof import("crypto");

const ms = (d: unknown) => (d instanceof Date ? String(d.getTime()) : d == null ? "null" : String(new Date(String(d)).getTime()));
const hex = (x: unknown) => (x && typeof x === "object" && "toHexString" in x ? (x as { toHexString(): string }).toHexString() : String(x));

async function main() {
  const pg = new PG.PrismaClient({ datasources: { db: { url: arg("pg") } } });
  const mc = new MongoClient(arg("mongo"));
  await mc.connect();
  const db = mc.db();
  const all = async (c: string) => db.collection(c).find({}).toArray();
  const out: Record<string, { postgres: string; mongo: string; equal: boolean }> = {};
  const put = (t: string, postgres: string, mongo: string) => (out[t] = { postgres, mongo, equal: postgres === mongo });

  const plans = await all("SubscriptionPlan");
  const planName = new Map(plans.map((p) => [hex(p._id), String(p.name)]));
  const versions = await all("SubscriptionPlanVersion");
  const versionNo = new Map(versions.map((v) => [hex(v._id), String(v.version)]));
  const companies = await all("Company");
  const companyName = new Map(companies.map((c) => [hex(c._id), String(c.name)]));
  const promos = await all("PromoCode");
  const codeOf = new Map(promos.map((c) => [hex(c._id), String(c.code)]));
  const pgOne = async (sql: string) => (await pg.$queryRawUnsafe<Array<Record<string, string>>>(sql))[0];
  const pgSum = async (sql: string) => Object.values(await pgOne(sql))[0];

  // ---- money: the map's columns, PostgreSQL inside PostgreSQL --------------------------------------------------------
  put("SubscriptionPlan", await pgSum(moneyChecksumSql("SubscriptionPlan", { key: ["t.name", "t.is_deleted"] })), checksumOfLines(plans.map((p) => moneyChecksumLine("SubscriptionPlan", p, [p.name, p.isDeleted]))));
  put(
    "SubscriptionPlanVersion",
    await pgSum(moneyChecksumSql("SubscriptionPlanVersion", { key: ["p.name", "t.version"], from: `JOIN subscription_plan p ON p.id = t.plan_id` })),
    checksumOfLines(versions.map((v) => moneyChecksumLine("SubscriptionPlanVersion", v, [planName.get(hex(v.planId)), v.version]))),
  );
  put("PromoCode", await pgSum(moneyChecksumSql("PromoCode", { key: ["t.code", "t.is_deleted"] })), checksumOfLines(promos.map((c) => moneyChecksumLine("PromoCode", c, [c.code, c.isDeleted]))));
  const usages = await all("PromoCodeUsage");
  put(
    "PromoCodeUsage",
    await pgSum(moneyChecksumSql("PromoCodeUsage", { key: ["c.code"], from: `JOIN promo_code c ON c.id = t.promo_code_id` })),
    checksumOfLines(usages.map((u) => moneyChecksumLine("PromoCodeUsage", u, [codeOf.get(hex(u.promoCodeId))]))),
  );

  // ---- state that decides money ---------------------------------------------------------------------------------------
  const pgLines = async (sql: string) => (await pg.$queryRawUnsafe<Array<{ l: string }>>(sql)).map((r) => r.l);
  put(
    "SubscriptionPlanFeature",
    checksumOfLines(await pgLines(`SELECT p.name||'|'||f.feature_key||'|'||f.value_type::text||'|'||f.value AS l FROM subscription_plan_feature f JOIN subscription_plan p ON p.id = f.plan_id`)),
    checksumOfLines((await all("SubscriptionPlanFeature")).map((f) => [planName.get(hex(f.planId)), f.featureKey, f.valueType, f.value].join("|"))),
  );
  put(
    "CompanyMembership",
    checksumOfLines(
      await pgLines(
        `SELECT co.name||'|'||p.name||'|'||coalesce(v.version::text,'null')||'|'||m.status::text||'|'||coalesce(round(extract(epoch from m.start_date)*1000)::bigint::text,'null')||'|'||coalesce(round(extract(epoch from m.end_date)*1000)::bigint::text,'null') AS l FROM company_membership m JOIN company co ON co.id = m.company_id JOIN subscription_plan p ON p.id = m.plan_id LEFT JOIN subscription_plan_version v ON v.id = m.plan_version_id`,
      ),
    ),
    checksumOfLines((await all("CompanyMembership")).map((m) => [companyName.get(hex(m.companyId)), planName.get(hex(m.planId)), m.planVersionId ? versionNo.get(hex(m.planVersionId)) ?? "null" : "null", m.status, ms(m.startDate), ms(m.endDate)].join("|"))),
  );
  const byName = (a: string, b: string) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  const pgLists = await pg.$queryRawUnsafe<Array<{ code: string; d: boolean; names: string[] | null }>>(
    `SELECT c.code, c.is_deleted AS d, (SELECT array_agg(co.name) FROM promo_code_company pc JOIN company co ON co.id = pc.company_id WHERE pc.promo_code_id = c.id) AS names FROM promo_code c`,
  );
  put(
    "PromoCodeCompanies",
    checksumOfLines(pgLists.map((r) => [r.code, String(r.d), [...new Set(r.names ?? [])].sort(byName).join(",")].join("|"))),
    checksumOfLines(promos.map((c) => [c.code, String(c.isDeleted), [...new Set(((c.companyIds as unknown[]) ?? []).map((x) => companyName.get(hex(x)) ?? hex(x)))].sort(byName).join(",")].join("|"))),
  );

  await mc.close();
  await pg.$disconnect();
  const tables = Object.keys(out).sort();
  const combined = (arm: "postgres" | "mongo") => crypto.createHash("sha256").update(tables.map((t) => `${t} ${out[t][arm]}`).join("\n"), "utf8").digest("hex");
  const equal = tables.every((t) => out[t].equal);
  const file = { map: "apps/api/scripts/p2/write-comparator/money-checksum.ts (MONEY_CHECKSUM_TABLES)", moneyTables: Object.keys(MONEY_CHECKSUM_TABLES).filter((t) => ["SubscriptionPlan", "SubscriptionPlanVersion", "PromoCode", "PromoCodeUsage"].includes(t)), tables: Object.fromEntries(tables.map((t) => [t, out[t]])), postgres: combined("postgres"), mongo: combined("mongo"), equal };
  fs.writeFileSync(arg("out"), JSON.stringify(file, null, 2) + "\n");
  process.exit(equal ? 0 : 1);
}
main().catch((e) => {
  console.error(e);
  process.exit(2);
});
