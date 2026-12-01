/*
 * TICKET 55 - THE SHIM ON A REAL PostgreSQL, against its own throwaway database.
 *
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=postgresql://.../m2_shim_probe \
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/probe-shim-live.ts --out <report.json>
 *
 * The database must already carry schema.postgres.prisma (prisma db push). Rows are written with
 * raw SQL under `session_replication_role = replica` so no parent chain has to be manufactured; the
 * rows are read back two ways:
 *   CONTROL - a client constructed from the generated PostgreSQL client with NO omit at all, which
 *             is what every lane before ticket 55 ran: the translation-added columns are there.
 *             This is what proves a plant landed before the shim's result is believed.
 *   APP     - src/lib/prisma.ts's own client, on its SUKAAN_DB=postgres branch: the shim.
 *
 * Claims, each a named check in the report:
 *   control-sees-added     the control read returns legacyId, companyId (and a planted column, if
 *                          the schema carries one) on a LeaseTenant row: the columns are real and populated
 *   app-strips-nested      Lease with `include: { tenants: true }` (the leases lane's own shape): no
 *                          legacyId on the Lease, no legacyId / companyId / plant on its tenants
 *   app-keeps-originals    every field the MongoDB LeaseTenant has is still in the app's row
 *   audit-image-verbatim   AuditLog.oldData/newData/metadata come back byte-for-byte as stored, legacyId
 *                          and companyId keys INSIDE them included; only the row's own legacyId is hidden
 *   gateway-verbatim       WaafiPayTransaction.rawResponse the same
 *   select-by-name         `select: { legacyId: true, companyId: true }` still returns both
 *   write-returns-stripped an update's returned row is stripped, and the column is still in the table
 *   renamed-companyId-survives  a whole-row UtilityCompany read keeps companyId (MongoDB's
 *                          parentCompanyId, renamed - RENAMED_NOT_ADDED) and loses legacyId
 *
 * Exit 0 = every check held. 1 = a check failed. 2 = could not run.
 */
import fs from "fs";
import path from "path";
import { Prisma as MongoPrisma } from "@prisma/client";

const API = path.resolve(__dirname, "..", "..");
const OUT = (() => {
  const i = process.argv.indexOf("--out");
  return i >= 0 ? process.argv[i + 1] : null;
})();

function die(why: string, detail: unknown = null): never {
  process.stdout.write(JSON.stringify({ gate: "m2-probe-shim-live", ran: false, why, detail }, null, 2) + "\n");
  process.exit(2);
}

type Row = Record<string, unknown>;
type Client = {
  $transaction<T>(fn: (tx: Client) => Promise<T>): Promise<T>;
  $executeRawUnsafe(q: string, ...v: unknown[]): Promise<number>;
  $queryRawUnsafe<T = Row[]>(q: string, ...v: unknown[]): Promise<T>;
  $disconnect(): Promise<void>;
  [model: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

/** One row into `table`: given values, then every NOT NULL column without a default filled by type. */
async function insert(tx: Client, table: string, given: Record<string, unknown>) {
  const cols = await tx.$queryRawUnsafe<Array<{ column_name: string; data_type: string; udt_name: string }>>(
    `select column_name, data_type, udt_name from information_schema.columns
      where table_schema = current_schema() and table_name = $1 and is_nullable = 'NO' and column_default is null`,
    table,
  );
  const values: Record<string, unknown> = { ...given };
  const casts: Record<string, string> = {};
  for (const c of cols) {
    if (c.column_name in values) continue;
    if (c.data_type === "USER-DEFINED") {
      const [e] = await tx.$queryRawUnsafe<Array<{ l: string }>>(
        `select e.enumlabel as l from pg_type t join pg_enum e on e.enumtypid = t.oid where t.typname = $1 order by e.enumsortorder limit 1`,
        c.udt_name,
      );
      values[c.column_name] = e.l;
      casts[c.column_name] = `"${c.udt_name}"`;
    } else if (/char|text/.test(c.data_type)) values[c.column_name] = `probe-${c.column_name}`;
    else if (/int|numeric|double|real/.test(c.data_type)) values[c.column_name] = 0;
    else if (c.data_type === "boolean") values[c.column_name] = false;
    else if (/timestamp|date/.test(c.data_type)) values[c.column_name] = new Date("2026-12-01T00:00:00Z");
    else if (/json/.test(c.data_type)) values[c.column_name] = "{}";
    else if (c.data_type === "ARRAY") values[c.column_name] = [];
    else die(`no filler for ${table}.${c.column_name} (${c.data_type})`);
  }
  const names = Object.keys(values);
  const types = await tx.$queryRawUnsafe<Array<{ column_name: string; udt_name: string; data_type: string }>>(
    `select column_name, udt_name, data_type from information_schema.columns where table_schema = current_schema() and table_name = $1`,
    table,
  );
  const t = new Map(types.map((x) => [x.column_name, x]));
  const ph = names.map((n, i) => {
    const ty = t.get(n);
    if (!ty) die(`${table} has no column ${n}`);
    const cast = casts[n] ?? (ty.data_type === "USER-DEFINED" ? `"${ty.udt_name}"` : /json/.test(ty.data_type) ? "jsonb" : null);
    return cast ? `$${i + 1}::${cast}` : `$${i + 1}`;
  });
  await tx.$executeRawUnsafe(
    `insert into "${table}" (${names.map((n) => `"${n}"`).join(", ")}) values (${ph.join(", ")})`,
    ...names.map((n) => values[n]),
  );
}

async function main() {
  if ((process.env.SUKAAN_DB || "").toLowerCase() !== "postgres") die("SUKAAN_DB must be postgres: the probe judges the app's postgres branch");
  const url = process.env.DATABASE_URL_POSTGRES;
  if (!url || !/\/m2_shim_probe(\?|$)/.test(url)) die("DATABASE_URL_POSTGRES must name the probe's own database m2_shim_probe");

  // eslint-disable-next-line @typescript-eslint/no-require-imports -- a generated client at a runtime path, as fixture-lane.ts loads it
  const pgModule = require(path.join(API, "node_modules", ".prisma", "client-postgres"));
  const control: Client = new pgModule.PrismaClient({ datasourceUrl: url });
  const app: Client = (await import("@/lib/prisma")).default as unknown as Client;
  const planted = pgModule.Prisma.dmmf.datamodel.models
    .find((m: { name: string }) => m.name === "LeaseTenant")
    .fields.some((f: { name: string }) => f.name === "shimPlantedColumn");

  const image = { before: { legacyId: "65aa00000000000000000001", companyId: "C-image", amount: "12.34" }, nested: [{ legacyId: "x" }] };
  const gateway = { responseCode: "2001", params: { legacyId: "gw-legacy", companyId: "gw-company", txAmount: "5.00" } };

  // Table names from the client's own mapping, not guessed.
  const tableOf = (model: string) =>
    (pgModule.Prisma.dmmf.datamodel.models.find((m: { name: string }) => m.name === model) as { dbName: string | null; name: string }).dbName ?? model;
  const leaseTable = tableOf("Lease");
  const leaseTenantTable = tableOf("LeaseTenant");
  const auditTable = tableOf("AuditLog");
  const waafiTable = tableOf("WaafiPayTransaction");
  const utilityCompanyTable = tableOf("UtilityCompany");

  await control.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
    for (const t of [leaseTenantTable, leaseTable, auditTable, waafiTable, utilityCompanyTable]) await tx.$executeRawUnsafe(`delete from "${t}"`);
    await insert(tx, leaseTable, { id: "probe-lease", legacy_id: "65aa000000000000000000a1" });
    await insert(tx, leaseTenantTable, {
      id: "probe-lt",
      legacy_id: "65aa000000000000000000b1",
      lease_id: "probe-lease",
      tenant_id: "probe-tenant",
      company_id: "probe-company",
      ...(planted ? { shim_planted_column: "planted-value" } : {}),
    });
  });
  await control.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
    await insert(tx, auditTable, { id: "probe-audit", legacy_id: "65aa000000000000000000c1", old_data: JSON.stringify(image), new_data: JSON.stringify(image), metadata: JSON.stringify(gateway) });
    await insert(tx, waafiTable, { id: "probe-waafi", legacy_id: "65aa000000000000000000d1", raw_response: JSON.stringify(gateway) });
    await insert(tx, utilityCompanyTable, { id: "probe-uc", legacy_id: "65aa000000000000000000e1", company_id: "probe-parent-company" });
  });

  const checks: Record<string, { pass: boolean; detail: unknown }> = {};
  const check = (name: string, pass: boolean, detail: unknown) => (checks[name] = { pass, detail });

  const ctl = (await control.leaseTenant.findFirst({ where: { id: "probe-lt" } })) as Row;
  check("control-sees-added", ctl?.legacyId === "65aa000000000000000000b1" && ctl?.companyId === "probe-company" && (!planted || ctl?.shimPlantedColumn === "planted-value"), {
    planted,
    keys: Object.keys(ctl ?? {}).sort(),
  });

  const lease = (await app.lease.findFirst({ where: { id: "probe-lease" }, include: { tenants: true } })) as Row & { tenants: Row[] };
  const lt = lease?.tenants?.[0] ?? {};
  const added = ["legacyId", "companyId", ...(planted ? ["shimPlantedColumn"] : [])];
  check("app-strips-nested", !!lease && !("legacyId" in lease) && lease.tenants.length === 1 && added.every((k) => !(k in lt)), {
    leaseKeys: Object.keys(lease ?? {}).sort(),
    tenantKeys: Object.keys(lt).sort(),
  });

  const mongoLt = MongoPrisma.dmmf.datamodel.models.find((m) => m.name === "LeaseTenant")!.fields.filter((f) => f.kind !== "object").map((f) => f.name);
  check("app-keeps-originals", mongoLt.every((k) => k in lt), { mongoFields: mongoLt, missing: mongoLt.filter((k) => !(k in lt)) });

  // TWO comparisons per Json value. (a) app vs CONTROL, byte-for-byte: the shim's own effect, isolated
  // - the same row read with and without it. (b) vs what was WRITTEN, key order ignored: jsonb
  // normalises key order on storage (measured on the first run of this probe), which is the
  // database's doing on both clients alike, not the shim's.
  const canon = (v: unknown): string =>
    JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
  const audit = (await app.auditLog.findFirst({ where: { id: "probe-audit" } })) as Row;
  const auditCtl = (await control.auditLog.findFirst({ where: { id: "probe-audit" } })) as Row;
  const jsonSame = (a: Row, b: Row, k: string) => JSON.stringify(a?.[k]) === JSON.stringify(b?.[k]);
  check(
    "audit-image-verbatim",
    !!audit &&
      !("legacyId" in audit) &&
      auditCtl?.legacyId === "65aa000000000000000000c1" &&
      ["oldData", "newData", "metadata"].every((k) => jsonSame(audit, auditCtl, k)) &&
      canon(audit.oldData) === canon(image) &&
      canon(audit.newData) === canon(image) &&
      canon(audit.metadata) === canon(gateway),
    { oldData: audit?.oldData, metadata: audit?.metadata, rowKeys: Object.keys(audit ?? {}).sort() },
  );

  const waafi = (await app.waafiPayTransaction.findFirst({ where: { id: "probe-waafi" } })) as Row;
  const waafiCtl = (await control.waafiPayTransaction.findFirst({ where: { id: "probe-waafi" } })) as Row;
  check(
    "gateway-verbatim",
    !!waafi && !("legacyId" in waafi) && jsonSame(waafi, waafiCtl, "rawResponse") && canon(waafi.rawResponse) === canon(gateway),
    { rawResponse: waafi?.rawResponse },
  );

  // RENAMED, NOT ADDED (review fix 1): UtilityCompany.companyId is MongoDB's parentCompanyId under its
  // ADR-054 name. The shim must leave it on the row, so the translation seam (PR #28) can rename it back.
  const uc = (await app.utilityCompany.findFirst({ where: { id: "probe-uc" } })) as Row;
  check("renamed-companyId-survives", !!uc && uc.companyId === "probe-parent-company" && !("legacyId" in uc), {
    companyId: uc?.companyId,
    hasLegacyId: !!uc && "legacyId" in uc,
  });

  const named = (await app.leaseTenant.findFirst({ where: { id: "probe-lt" }, select: { legacyId: true, companyId: true } })) as Row;
  check("select-by-name", named?.legacyId === "65aa000000000000000000b1" && named?.companyId === "probe-company", named);

  const updated = (await app.leaseTenant.update({ where: { id: "probe-lt" }, data: { isActive: false } })) as Row;
  const [still] = await control.$queryRawUnsafe<Array<{ company_id: string; legacy_id: string }>>(`select company_id, legacy_id from "${leaseTenantTable}" where id = 'probe-lt'`);
  check("write-returns-stripped", added.every((k) => !(k in updated)) && still?.company_id === "probe-company" && still?.legacy_id === "65aa000000000000000000b1", {
    returnedKeys: Object.keys(updated).sort(),
    table: still,
  });

  await control.$disconnect();
  await app.$disconnect();
  const pass = Object.values(checks).every((c) => c.pass);
  const report = { gate: "m2-probe-shim-live", ran: true, pass, planted, database: url.replace(/\/\/[^@]*@/, "//***@"), checks };
  const json = JSON.stringify(report, null, 2) + "\n";
  if (OUT) fs.writeFileSync(OUT, json);
  process.stdout.write(json);
  process.exit(pass ? 0 : 1);
}

main().catch((e) => die((e as Error).message, (e as Error).stack));
