/**
 * #204 (P3 M25, PLATFORM BILLING A - THE CATALOGUE) ON A REAL POSTGRESQL, with real rows.
 *
 * Plan 01 section 2 item 5: a FakePrisma test does not count for a 2xx that writes money. So the two NestJS
 * controllers, with the ports their module binds (the very service functions Express called), run here through the
 * process's REAL client (src/lib/prisma.ts with SUKAAN_DB=postgres - the translation seam included, so a promo code's
 * Company list goes through its join table) against real tables:
 *   1. every 2xx that writes money: a plan created (its version 1, its prices), a price change (a version appended,
 *      the mirror moved, no Company's membership moved), a version-less plan recording version 1 at its own prices, a
 *      membership moved onto another version, a promo code created and edited (its discount), its Company list;
 *   2. the money as given: a sub-cent price is stored to the last digit (batch 1 ruling 4);
 *   3. the owner's rulings of 17 Dec: ruling 6 (a percentage over 100 is a 400, nothing written - created so or edited
 *      into one), ruling 6 by analogy (a feature value naming no definition is a 400, nothing written, the old values
 *      kept), ruling 8 (a deleted plan's name and a deleted code are reusable);
 *   4. the writes Express made outside a transaction stay so: the audit row of a price change is written after the
 *      version, so an audit write that fails (a CHECK planted in this test's own schema refuses "Doomed") leaves the
 *      version and the moved mirror, and answers 500 - and RECORD_VERSION_ONE_FIRST refuses a version-less plan priced
 *      at anything but its own prices.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database the test may write a schema into: CI's gate job sets it
 * and scripts/suite-shards.js registers this file with that variable in POSTGRES_SUITES, as unit-type-rulings (#146).
 * The test makes and drops its OWN schema (`p3_204_catalogue_<pid>`), holding only the tables these routes touch, cut
 * from migrations-postgres/0001 with their enums, the CHECK and the two live-name indexes from 0002, the feature key's
 * foreign key from 0001, and the folded columns from 0004.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PlansController } from "./presentation/plans.controller";
import type { PromoCodesController } from "./presentation/promo-codes.controller";

const URL_ = process.env.LEDGER_TOTALS_PG_URL ?? "";
const API = path.resolve(__dirname, "..", "..", "..", "..");
const SCHEMA = `p3_204_catalogue_${process.pid}`;
const TABLES = [
  "user",
  "company",
  "company_membership",
  "subscription_plan",
  "subscription_plan_version",
  "subscription_feature_definition",
  "subscription_plan_feature",
  "promo_code",
  "promo_code_company",
  "promo_code_usage",
  "audit_log",
];

type Raw = {
  $executeRawUnsafe: (q: string, ...v: unknown[]) => Promise<number>;
  $queryRawUnsafe: <T>(q: string, ...v: unknown[]) => Promise<T>;
  $disconnect: () => Promise<void>;
};

const MIGRATIONS = path.join(API, "prisma", "migrations-postgres");
const read = (f: string) => fs.readFileSync(path.join(MIGRATIONS, f), "utf8");
const one = (re: RegExp, text: string, what: string) => {
  const m = re.exec(text);
  if (!m) throw new Error(`${what} was not found in the migrations`);
  return m[0];
};
/** Exactly the DDL these tables need, cut from the committed migrations - one statement each. */
function ddl(): string[] {
  const m1 = read("0001_prisma_baseline.sql");
  const m2 = read("0002_raw_ddl_prisma_cannot_express.sql");
  const m4 = read("0004_text_search_folded_companions.sql");
  const tables = TABLES.map((t) => one(new RegExp(`CREATE TABLE "${t}" \\([\\s\\S]*?\\n\\);`), m1, `${t}'s CREATE TABLE`));
  const enums = [...new Set(tables.flatMap((t) => [...t.matchAll(/\s"([A-Z][A-Za-z]+)"(?:\[\])?\s/g)].map((m) => m[1])))].map((name) =>
    one(new RegExp(`CREATE TYPE "${name}" AS ENUM \\([^;]*\\);`), m1, `the enum ${name}`),
  );
  const uniques = [
    one(/CREATE UNIQUE INDEX "subscription_feature_definition_feature_key_key"[^\n]*;/, m1, "the feature key's unique index"),
    one(/CREATE UNIQUE INDEX "subscription_plan_version_plan_id_version_key"[^\n]*;/, m1, "a plan's version number unique index"),
  ].filter((s) => !tables.some((t) => t.includes(s)));
  const fk = one(/ALTER TABLE "subscription_plan_feature" ADD CONSTRAINT "subscription_plan_feature_feature_key_fkey"[^\n]*;/, m1, "the feature key's foreign key");
  const check = one(/ALTER TABLE "promo_code" ADD CONSTRAINT "promo_code_discount_value_agrees_with_discount_type" CHECK \([\s\S]*?\);/, m2, "ruling 6's CHECK");
  const live = [
    one(/CREATE UNIQUE INDEX "promo_code_code_live_key"[^\n]*;/, m2, "promo_code_code_live_key"),
    one(/CREATE UNIQUE INDEX "subscription_plan_name_live_key"[^\n]*;/, m2, "subscription_plan_name_live_key"),
  ];
  const foldFn = one(/CREATE OR REPLACE FUNCTION sukaan_case_fold[^\n]*\$fold\$;/, m4, "sukaan_case_fold");
  const folded = TABLES.flatMap((t) => [...m4.matchAll(new RegExp(`ALTER TABLE "${t}" ADD COLUMN "[a-z_]+_folded"[^\\n]*;`, "g"))].map((m) => m[0]));
  return [foldFn, ...enums, ...tables, ...uniques, fk, check, ...live, ...folded];
}

let raw: Raw;
let plans: PlansController;
let promos: PromoCodesController;

type Answer = { status: number; body: { success: boolean; data?: any; error?: unknown; code?: string } };
const req = (params: Record<string, string>, body: unknown) =>
  ({ params, body, query: {}, user: { id: "u-global" }, socket: { remoteAddress: "127.0.0.1" }, get: () => "vitest" }) as never;
function res(): { r: never; answer: () => Answer } {
  let status = 0;
  let body: Answer["body"] = { success: false };
  const r = {
    status(c: number) {
      status = c;
      return r;
    },
    json(b: Answer["body"]) {
      body = JSON.parse(JSON.stringify(b));
      return r;
    },
  };
  return { r: r as never, answer: () => ({ status, body }) };
}
async function call(fn: (rq: never, rs: never) => Promise<void>, params: Record<string, string>, body?: unknown): Promise<Answer> {
  const out = res();
  await fn(req(params, body), out.r);
  return out.answer();
}
const q = <T>(sql: string, ...v: unknown[]) => raw.$queryRawUnsafe<T>(sql, ...v);

/** Every NOT NULL column without a default, given a value of its type (the shape of unit-type-rulings' unitRow). */
async function insert(table: string, given: Record<string, unknown>): Promise<void> {
  const cols = await q<Array<{ column_name: string; data_type: string; udt_name: string }>>(
    `SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND is_nullable = 'NO' AND column_default IS NULL AND is_generated = 'NEVER'`,
    SCHEMA,
    table,
  );
  const enumCols = await q<Array<{ column_name: string; udt_name: string }>>(
    `SELECT column_name, udt_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND data_type = 'USER-DEFINED'`,
    SCHEMA,
    table,
  );
  const values: Record<string, unknown> = {};
  const casts: Record<string, string> = {};
  for (const c of enumCols) casts[c.column_name] = `::"${c.udt_name}"`;
  for (const c of cols) {
    if (c.column_name in given) continue;
    if (c.data_type === "USER-DEFINED") {
      const [first] = await q<Array<{ l: string }>>(`SELECT e.enumlabel AS l FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = $1 ORDER BY e.enumsortorder LIMIT 1`, c.udt_name);
      values[c.column_name] = first.l;
    } else values[c.column_name] = filler(c.data_type);
  }
  Object.assign(values, given);
  const names = Object.keys(values);
  await raw.$executeRawUnsafe(`INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map((n, i) => `$${i + 1}${casts[n] ?? ""}`).join(", ")})`, ...Object.values(values));
}
function filler(type: string): unknown {
  if (type.startsWith("timestamp")) return new Date("2026-12-01T00:00:00.000Z");
  if (type === "boolean") return false;
  if (type === "integer" || type === "double precision" || type === "bigint") return 0;
  if (type === "jsonb" || type === "json") return {};
  if (type === "ARRAY") return [];
  return "x";
}

const T0 = new Date("2026-11-01T00:00:00.000Z");
const plan = (id: string, name: string, monthly: number, extra: Record<string, unknown> = {}) =>
  insert("subscription_plan", { id, name, monthly_price: monthly, setup_price: 50, price_per_extra_building: 20, max_buildings: 2, max_staff_users: 5, current_version: 1, is_active: true, is_deleted: false, sort_order: 1, updated_at: T0, ...extra });
const version = (id: string, planId: string, n: number, monthly: number) =>
  insert("subscription_plan_version", { id, plan_id: planId, version: n, monthly_price: monthly, setup_price: 50, price_per_extra_building: 20, max_buildings: 2, max_staff_users: 5, effective_from: T0, reason: "seeded" });
const definition = (key: string) => insert("subscription_feature_definition", { id: `fd-${key}`, feature_key: key, label: key, sort_order: 1, is_deleted: false, updated_at: T0 });
const feature = (planId: string, key: string, value: string) => insert("subscription_plan_feature", { id: `pf-${planId}-${key}`, plan_id: planId, feature_key: key, value_type: "TEXT", value, updated_at: T0 });
const planRows = (name: string) => q<Array<{ id: string; monthly_price: number; is_deleted: boolean; current_version: number }>>(`SELECT id, monthly_price, is_deleted, current_version FROM subscription_plan WHERE name = $1 ORDER BY is_deleted DESC`, name);
const versionsOf = (planId: string) => q<Array<{ version: number; monthly_price: number; reason: string }>>(`SELECT version, monthly_price, reason FROM subscription_plan_version WHERE plan_id = $1 ORDER BY version`, planId);
const featuresOf = (planId: string) => q<Array<{ feature_key: string; value: string }>>(`SELECT feature_key, value FROM subscription_plan_feature WHERE plan_id = $1 ORDER BY feature_key`, planId);
const promoRows = (code: string) =>
  q<Array<{ id: string; discount_type: string; discount_value: number; is_deleted: boolean }>>(`SELECT id, discount_type::text, discount_value, is_deleted FROM promo_code WHERE code = $1 ORDER BY is_deleted DESC`, code);
const audits = () => q<Array<{ action: string; description: string }>>(`SELECT action, description FROM audit_log ORDER BY "timestamp", description`);

describe.skipIf(!URL_)("#204 the platform catalogue on a real PostgreSQL", () => {
  beforeAll(async () => {
    const pg = createRequire(__filename)(path.join(API, "node_modules", ".prisma", "client-postgres")) as { PrismaClient: new (o: unknown) => Raw };
    const sep = URL_.includes("?") ? "&" : "?";
    const scoped = `${URL_}${sep}schema=${SCHEMA}`;
    const adminDb = new pg.PrismaClient({ datasources: { db: { url: URL_ } } });
    await adminDb.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await adminDb.$executeRawUnsafe(`CREATE SCHEMA "${SCHEMA}"`);
    await adminDb.$disconnect();
    raw = new pg.PrismaClient({ datasources: { db: { url: scoped } } });
    for (const statement of ddl()) await raw.$executeRawUnsafe(statement);
    // THE PLANT for the audit write that fails after the version, inside PostgreSQL.
    await raw.$executeRawUnsafe(`ALTER TABLE audit_log ADD CONSTRAINT p3_204_doomed_audit CHECK (description NOT LIKE '%Doomed%')`);

    vi.stubEnv("SUKAAN_DB", "postgres");
    vi.stubEnv("DATABASE_URL_POSTGRES", scoped);
    vi.resetModules();
    const { PlansController: Plans } = await import("./presentation/plans.controller");
    const { PromoCodesController: Promos } = await import("./presentation/promo-codes.controller");
    const { ServicePlanCatalogue, ServicePromoCodeCatalogue, auditLogCatalogueTrail } = await import("./infrastructure/service.catalogue");
    plans = new Plans(new ServicePlanCatalogue(), auditLogCatalogueTrail);
    promos = new Promos(new ServicePromoCodeCatalogue());

    await insert("user", { id: "u-global", email: "global@x.test", name: "Gacal", role: "GLOBAL_ADMIN", is_deleted: false, is_active: true, updated_at: T0 });
    await plan("p-growth", "Growth", 120, { current_version: 2 });
    await version("v-growth-1", "p-growth", 1, 100);
    await version("v-growth-2", "p-growth", 2, 120);
    await plan("p-other", "Other", 200);
    await version("v-other-1", "p-other", 1, 200);
    await plan("p-bare", "Founders", 60);
    await plan("p-doomed", "Doomed Plan", 300);
    await version("v-doomed-1", "p-doomed", 1, 300);
    await plan("p-gone", "Gone", 10, { is_deleted: true });
    await plan("p-gone-too", "Gone Too", 10, { is_deleted: true });
    await definition("support");
    await definition("units");
    await feature("p-other", "support", "Phone");
    await insert("company", { id: "c-hamar", name: "Hamar Homes", is_deleted: false, current_plan_id: "p-growth", updated_at: T0 });
    await insert("company", { id: "c-jubba", name: "Jubba Homes", is_deleted: false, updated_at: T0 });
    await insert("company_membership", { id: "m-hamar", company_id: "c-hamar", plan_id: "p-growth", plan_version_id: "v-growth-1", start_date: T0, end_date: new Date("2027-11-01T00:00:00.000Z"), status: "ACTIVE", updated_at: T0 });
  }, 120_000);

  afterAll(async () => {
    if (!raw) return;
    const prisma = (await import("@/lib/prisma")).default as unknown as { $disconnect: () => Promise<void> };
    await prisma.$disconnect();
    await raw.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await raw.$disconnect();
    vi.unstubAllEnvs();
  });

  it("POST /plans 201: the plan, its version 1 at the prices given - a sub-cent price to the last digit - its values, and the audit row", async () => {
    const a = await call(plans.create.bind(plans), {}, { name: "Scale", monthlyPrice: 33.335, setupPrice: "0", maxBuildings: 10, maxStaffUsers: -1, features: [{ featureKey: "units", valueType: "UNLIMITED", value: "Unlimited" }] });
    expect(a.status).toBe(201);
    const [row] = await planRows("Scale");
    expect(row).toMatchObject({ monthly_price: 33.335, current_version: 1, is_deleted: false });
    expect(await versionsOf(row.id)).toEqual([{ version: 1, monthly_price: 33.335, reason: expect.any(String) }]);
    expect(await featuresOf(row.id)).toEqual([{ feature_key: "units", value: "Unlimited" }]);
    expect((await audits()).filter((x) => x.description === "Created the plan Scale")).toHaveLength(1);
  });

  it("PUT /plans/:id/pricing 200: version 3 appended, the mirror moved, the Company's membership still on version 1", async () => {
    const a = await call(plans.pricing.bind(plans), { id: "p-growth" }, { monthlyPrice: 130.5, setupPrice: 50, pricePerExtraBuilding: 20, maxBuildings: 2, maxStaffUsers: 5, reason: "  2027 price " });
    expect(a.status).toBe(200);
    expect(a.body.data).toMatchObject({ version: { version: 3, monthlyPrice: 130.5, reason: "2027 price" }, companiesStillOnOlderPricing: 1 });
    expect((await versionsOf("p-growth")).map((v) => [v.version, v.monthly_price])).toEqual([[1, 100], [2, 120], [3, 130.5]]);
    expect((await planRows("Growth"))[0]).toMatchObject({ monthly_price: 130.5, current_version: 3 });
    expect(await q(`SELECT plan_version_id FROM company_membership WHERE id = 'm-hamar'`)).toEqual([{ plan_version_id: "v-growth-1" }]);
  });

  it("PUT /plans/:id/pricing: a version-less plan is refused anything but its own prices (409), then records version 1 at them", async () => {
    const refused = await call(plans.pricing.bind(plans), { id: "p-bare" }, { monthlyPrice: 65, setupPrice: 50, pricePerExtraBuilding: 20, maxBuildings: 2, maxStaffUsers: 5, reason: "rise" });
    expect(refused).toMatchObject({ status: 409, body: { code: "RECORD_VERSION_ONE_FIRST" } });
    expect(await versionsOf("p-bare")).toEqual([]);
    const ok = await call(plans.pricing.bind(plans), { id: "p-bare" }, { monthlyPrice: 60, setupPrice: 50, pricePerExtraBuilding: 20, maxBuildings: 2, maxStaffUsers: 5, reason: "write down what it costs" });
    expect(ok.status).toBe(200);
    expect(await versionsOf("p-bare")).toEqual([{ version: 1, monthly_price: 60, reason: "write down what it costs" }]);
  });

  it("PUT /plans/:id/pricing 500: the audit write fails after the version - the version and the mirror stay (no transaction, as on Express)", async () => {
    const a = await call(plans.pricing.bind(plans), { id: "p-doomed" }, { monthlyPrice: 310, setupPrice: 50, pricePerExtraBuilding: 20, maxBuildings: 2, maxStaffUsers: 5, reason: "rise" });
    expect(a).toMatchObject({ status: 500, body: { error: "Failed to change the plan's pricing" } });
    expect((await versionsOf("p-doomed")).map((v) => v.monthly_price)).toEqual([300, 310]);
    expect((await planRows("Doomed Plan"))[0]).toMatchObject({ monthly_price: 310, current_version: 2 });
  });

  it("PUT /plans/memberships/:id/version 200: the Company moved onto version 2 of its own plan; another plan's version is refused", async () => {
    const wrong = await call(plans.moveVersion.bind(plans), { membershipId: "m-hamar" }, { planVersionId: "v-other-1", reason: "wrong plan" });
    expect(wrong).toMatchObject({ status: 400, body: { code: "NOT_THIS_PLANS_VERSION" } });
    const a = await call(plans.moveVersion.bind(plans), { membershipId: "m-hamar" }, { planVersionId: "v-growth-2", reason: "agreed" });
    expect(a.status).toBe(200);
    expect(await q(`SELECT plan_version_id FROM company_membership WHERE id = 'm-hamar'`)).toEqual([{ plan_version_id: "v-growth-2" }]);
  });

  it("ruling 6 by analogy (FK): a feature value naming no definition is a 400 and nothing is written - on create and on replace", async () => {
    const c = await call(plans.create.bind(plans), {}, { name: "Dangling", monthlyPrice: 5, setupPrice: 0, maxBuildings: 1, maxStaffUsers: 1, features: [{ featureKey: "m25_no_such", valueType: "TEXT", value: "x" }] });
    expect(c).toMatchObject({ status: 400, body: { code: "FEATURE_NOT_DEFINED" } });
    expect(await planRows("Dangling")).toEqual([]);
    const r = await call(plans.replaceFeatures.bind(plans), { id: "p-other" }, { features: [{ featureKey: "support", valueType: "TEXT", value: "Email" }, { featureKey: "m25_no_such", valueType: "TEXT", value: "x" }] });
    expect(r).toMatchObject({ status: 400, body: { code: "FEATURE_NOT_DEFINED" } });
    expect(await featuresOf("p-other")).toEqual([{ feature_key: "support", value: "Phone" }]);
    const ok = await call(plans.replaceFeatures.bind(plans), { id: "p-other" }, { features: [{ featureKey: "units", valueType: "NUMBER", value: " 40 " }] });
    expect(ok.status).toBe(200);
    expect(await featuresOf("p-other")).toEqual([{ feature_key: "units", value: "40" }]);
  });

  it("ruling 8: a deleted plan's name is reusable - created anew, and a live plan renamed to another deleted name; a live name stays taken", async () => {
    const a = await call(plans.create.bind(plans), {}, { name: "Gone", monthlyPrice: 11, setupPrice: 0, maxBuildings: 1, maxStaffUsers: 1 });
    expect(a.status).toBe(201);
    expect((await planRows("Gone")).map((p) => p.is_deleted)).toEqual([true, false]);
    const taken = await call(plans.update.bind(plans), { id: "p-other" }, { name: "Gone" });
    expect(taken).toMatchObject({ status: 400, body: { code: "NAME_TAKEN" } });
    const renamed = await call(plans.update.bind(plans), { id: "p-other" }, { name: "Gone Too" });
    expect(renamed.status).toBe(200);
    expect((await planRows("Gone Too")).map((p) => p.is_deleted)).toEqual([true, false]);
    expect((await planRows("Gone Too"))[1].id).toBe("p-other");
  });

  it("POST /promo-codes 201 and PUT 200: the discount as given, the code upper-cased, the Company list through its join table", async () => {
    const a = await call(promos.create.bind(promos), {}, { code: " hamar15 ", discountType: "PERCENTAGE", discountValue: "12.345", scope: "COMPANY_LIST", companyIds: ["c-jubba", "c-hamar", "c-hamar"] });
    expect(a.status).toBe(201);
    expect([...a.body.data.companyIds].sort()).toEqual(["c-hamar", "c-jubba"]);
    const [row] = await promoRows("HAMAR15");
    expect(row).toMatchObject({ discount_type: "PERCENTAGE", discount_value: 12.345, is_deleted: false });
    expect(await q(`SELECT company_id FROM promo_code_company WHERE promo_code_id = $1 ORDER BY company_id`, row.id)).toEqual([{ company_id: "c-hamar" }, { company_id: "c-jubba" }]);
    // The list is read where it decides: a listed Company is priced (12.345 per cent of 200).
    const priced = await call(promos.preview.bind(promos), { id: row.id }, { companyId: "c-hamar", amount: 200 });
    expect({ status: priced.status, error: priced.body.error, code: priced.body.code }).toEqual({ status: 200, error: undefined, code: undefined });
    expect(priced.body.data.discountApplied).toBe(24.69);
    expect(priced.body.data.finalAmount).toBeCloseTo(175.31, 10);
    const e = await call(promos.update.bind(promos), { id: row.id }, { discountValue: 100, companyIds: ["c-hamar"] });
    expect(e.status).toBe(200);
    expect((await promoRows("HAMAR15"))[0]).toMatchObject({ discount_value: 100 });
    expect(await q(`SELECT company_id FROM promo_code_company WHERE promo_code_id = $1`, row.id)).toEqual([{ company_id: "c-hamar" }]);
    // Jubba left the list: refused for the scope, and Hamar still priced.
    expect(await call(promos.preview.bind(promos), { id: row.id }, { companyId: "c-jubba", amount: 200 })).toMatchObject({ status: 400, body: { code: "PROMO_SCOPE" } });
    expect((await call(promos.preview.bind(promos), { id: row.id }, { companyId: "c-hamar", amount: 200 })).status).toBe(200);
  });

  it("ruling 6: a percentage over 100 is a 400 and nothing is written - created so, given a new value, or a fixed code turned into one", async () => {
    const c = await call(promos.create.bind(promos), {}, { code: "TOOMUCH", discountType: "PERCENTAGE", discountValue: 150 });
    expect(c).toMatchObject({ status: 400, body: { error: "A percentage discount cannot be more than 100" } });
    expect(await promoRows("TOOMUCH")).toEqual([]);
    const fixed = await call(promos.create.bind(promos), {}, { code: "FIXED150", discountType: "FIXED", discountValue: 150 });
    expect(fixed.status).toBe(201);
    const id = fixed.body.data.id as string;
    const turned = await call(promos.update.bind(promos), { id }, { discountType: "PERCENTAGE" });
    expect(turned).toMatchObject({ status: 400, body: { error: "A percentage discount cannot be more than 100" } });
    const [hamar] = await promoRows("HAMAR15");
    const raised = await call(promos.update.bind(promos), { id: hamar.id }, { discountValue: 100.01 });
    expect(raised.status).toBe(400);
    expect((await promoRows("FIXED150"))[0]).toMatchObject({ discount_type: "FIXED", discount_value: 150 });
    expect((await promoRows("HAMAR15"))[0]).toMatchObject({ discount_value: 100 });
    // A FIXED code keeps any positive value.
    expect((await call(promos.update.bind(promos), { id }, { discountValue: 175.5 })).status).toBe(200);
  });

  it("ruling 8: a deleted code is made again (201); a second live one is still refused", async () => {
    const a = await call(promos.create.bind(promos), {}, { code: "AGAIN", discountType: "FIXED", discountValue: 7 });
    expect(a.status).toBe(201);
    expect((await call(promos.remove.bind(promos), { id: a.body.data.id }, undefined)).status).toBe(200);
    const again = await call(promos.create.bind(promos), {}, { code: "again", discountType: "FIXED", discountValue: 8 });
    expect(again.status).toBe(201);
    expect((await promoRows("AGAIN")).map((p) => [p.is_deleted, p.discount_value])).toEqual([[true, 7], [false, 8]]);
    // createPromoCode's findUnique by code may meet the deleted row first (two rows share it now - the M26 note); the
    // live-code index refuses the second live row either way.
    expect((await call(promos.create.bind(promos), {}, { code: "AGAIN", discountType: "FIXED", discountValue: 9 })).status).toBe(400);
    expect((await promoRows("AGAIN")).filter((p) => !p.is_deleted)).toHaveLength(1);
  });
});
