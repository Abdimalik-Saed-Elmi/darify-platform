#!/usr/bin/env node
/*
 * M2 `m2-isset-translation` - STEP 1, THE MEASUREMENT THAT GATES THE TRANSLATION.
 *
 * `{ f: { isSet: false } }` is "the document never had the field". PostgreSQL has no such state, so
 * the translation rests entirely on WHAT THE IMPORT WROTE for a document that lacked the field.
 * This measures it, per field, and decides nothing by reading the migrator:
 *
 *   for each (model, field) below, in the MongoDB database named on the command line:
 *     ABSENT = documents with no such key, NULL = key present and null, then every other value
 *     class (false / true / set);
 *   for each of those documents, in every PostgreSQL database named, joined on legacy_id:
 *     what the column holds (NULL / false / true / set), and whether the row exists at all.
 *
 * The verdict per field is computed here and is this script's exit code:
 *   0 = every field is CLEAN for the translation its helper needs (see `need` below)
 *   1 = at least one field is a STOP, named in the report
 *   2 = it could not answer (a database unreachable, a model or column missing everywhere, or
 *       NOT-OBSERVED: the source holds no document lacking the field, so the import was never
 *       exercised on the one state the translation rests on)
 *
 * `need`:
 *   "null"  - the port emits `{ f: null }` for "null or absent". CLEAN iff every ABSENT document and
 *             every NULL document is NULL in PostgreSQL, and no document holding a value is NULL
 *             there (a NULL that was a value would be newly selected).
 *   "false" - the port emits `{ f: false }` for "false or absent" (notTrue on a column with
 *             DEFAULT false). CLEAN iff every ABSENT and every false document is false in
 *             PostgreSQL, every NULL document is NULL (MongoDB's notTrue does NOT match an explicit
 *             null, and neither may the port), and every true document is true.
 *   "false-or-null" - notTrue on a nullable column with NO default: ABSENT lands as NULL, so the
 *             port must emit `OR: [{ f: false }, { f: null }]`. That also selects a document whose
 *             field was an EXPLICIT null, which MongoDB's notTrue does not. CLEAN iff ABSENT -> NULL,
 *             false -> false, true -> true AND THE SOURCE HOLDS NO EXPLICIT NULL at all.
 *
 * A foreign key the fixture's migrator nulled because its target table is outside that lane's model
 * set shows here as "set -> NULL". That is a property of a partial fixture and it is still reported
 * as a STOP for that database: the measurement does not explain a figure away.
 *
 * Usage: node scripts/m2/measure-isset-fields.mjs --mongo=<url with db> --pg=<db,db,...> --out=<json> [--only=Model.field,...]
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..");
const { MongoClient } = require("mongodb");
const { Prisma: MongoPrisma } = require("@prisma/client");
const pgClientModule = require(path.join(API, "node_modules", ".prisma", "client-postgres"));

const flag = (n) => {
  const a = process.argv.find((x) => x.startsWith(`--${n}=`));
  return a ? a.slice(n.length + 3) : null;
};
const MONGO = flag("mongo");
const PG_DBS = (flag("pg") || "").split(",").filter(Boolean);
const OUT = flag("out");
const PG_BASE = process.env.M2_PG_BASE || "postgresql://sukaan:sukaan@localhost:5432";
if (!MONGO || PG_DBS.length === 0 || !OUT) {
  console.error("usage: --mongo=<url/db> --pg=<db,db> --out=<json>");
  process.exit(2);
}

const FIELDS = [
  { model: "Expense", field: "cancelledAt", need: "null", via: "notCancelled()" },
  { model: "FinancialPayment", field: "fromSecurityDeposit", need: "false", via: 'notTrue("fromSecurityDeposit")' },
  { model: "FinancialPayment", field: "fromHoldingDeposit", need: "false-or-null", via: 'notTrue("fromHoldingDeposit")' },
  { model: "Invoice", field: "isUtilityOnly", need: "false", via: 'notTrue("isUtilityOnly")' },
  { model: "UtilityCharge", field: "invoiceId", need: "null", via: 'nullOrUnset("invoiceId")' },
  { model: "InventoryItem", field: "stockOpenedAt", need: "null", via: "stock.service.ts unopenedStockItemIds" },
  { model: "SaleProduct", field: "stockOpenedAt", need: "null", via: "stock.service.ts unopenedStockItemIds" },
  { model: "Account", field: "bookRef", need: "null", via: "books.service.ts COMPANY_BOOK" },
  { model: "LedgerAccount", field: "bookRef", need: "null", via: "books.service.ts COMPANY_BOOK" },
  { model: "JournalEntry", field: "bookRef", need: "null", via: "books.service.ts COMPANY_BOOK" },
  { model: "JournalLine", field: "bookRef", need: "null", via: "books.service.ts COMPANY_BOOK" },
  { model: "ExpenseCategory", field: "ledgerAccountId", need: "null", via: "books.service.ts UNLINKED" },
  // M2 m2-tenancy-people: CompanyUsers.Controller.ts NOT_UTILITY_COMPANY_USER, a raw `{ isSet: false }` arm.
  { model: "User", field: "utilityCompanyId", need: "null", via: "CompanyUsers.Controller.ts NOT_UTILITY_COMPANY_USER" },
  // M2 m2-global-platform (ticket 49): alarm-feed.service.ts platform alarms, three raw `{ companyId: { isSet: false } }` arms on AuditLog.
  { model: "AuditLog", field: "companyId", need: "null", via: "alarm-feed.service.ts listPlatformAlarms / unseenPlatformAlarms / markAlarmSeen" },
  // M2 m2-messaging-webhooks (ticket 50): hidden-traces.ts optionalFieldNotIn, the null-or-absent arms of the SMS and outbound-message log filters.
  { model: "SmsMessage", field: "relatedEntityType", need: "null", via: "hidden-traces.ts optionalFieldNotIn (SmsAdminController listSmsMessages)" },
  { model: "OutboundMessage", field: "relatedType", need: "null", via: "hidden-traces.ts optionalFieldNotIn (OutboundMessageController list/get)" },
  // M2 ticket 59 (inline isSet port). ExpenseCategory.ledgerAccountId (books.service.ts UNLINKED) is above.
  { model: "SaleProduct", field: "baseUnitId", need: "null", via: "units-of-measure.service.ts baseUnitNotSet (mapLegacyItemUnits)" },
  { model: "InventoryItem", field: "baseUnitId", need: "null", via: "units-of-measure.service.ts baseUnitNotSet (mapLegacyItemUnits)" },
  { model: "PosSale", field: "status", need: "null", via: "shop-account.service.ts NOT_VOIDED_SALE (unset / null / COMPLETED)" },
  { model: "ReservationLink", field: "usedAt", need: "null", via: "reservation-link.service.ts NOT_USED" },
  { model: "ReservationLink", field: "revokedAt", need: "null", via: "reservation-link.service.ts NOT_REVOKED" },
  { model: "Company", field: "currentPlanId", need: "null", via: "prisma/seed.ts assignStarterTrialToCompanies" },
  // M2 ticket 79: utilityBillPeriodWhere (UtilityPortalController.ts), the utility dashboard's period
  // filter. `sukaan_b23_test` holds 0 UtilityBill rows, so this column has no source document to
  // measure there and the measurement is taken on the LANE COPY with ticket 79's plant in it: two
  // rows with the key ABSENT, one with an EXPLICIT null, three with a date.
  { model: "UtilityBill", field: "billingPeriodStart", need: "null", via: "UtilityPortalController.ts utilityBillPeriodWhere (GET /api/v1/utility/dashboard)" },
  // P2-12 (#110): activeInventoryItem (src/business/sales/inventory-item.service.ts), reached by POST
  // /sales/buildings/:buildingId/attachment/end and by sales attach. `sukaan_b23_test` holds 0
  // SalesInventoryItem rows, so it is measured on a lane copy with P2-12's plant in it: two rows with the
  // key ABSENT, one with an EXPLICIT null, three with a date (docs/docs/findings/P2-12-business-doors/measure).
  { model: "SalesInventoryItem", field: "effectiveTo", need: "null", via: "inventory-item.service.ts activeInventoryItem (POST /sales/buildings/:buildingId/attachment/end)" },
  // The invoicing runs: measured on the Phase 5 import of its live-shaped test data, with rows planted in each state.
  { model: "Lease", field: "endDate", need: "null", via: "auto-invoice.service.ts, bulk-invoice-generate.service.ts, occupancy.service.ts" },
  { model: "Invoice", field: "leaseId", need: "null", via: "invoice.service.ts loadRentCoverageInvoices (orUnlinked)" },
];
// --only=Model.field,Model.field measures a subset (a lane whose model set holds only those); absent = all.
const ONLY = (flag("only") || "").split(",").filter(Boolean);
if (ONLY.length) {
  const unknown = ONLY.filter((k) => !FIELDS.some((f) => `${f.model}.${f.field}` === k));
  if (unknown.length) { console.error(`--only names an unmeasured field: ${unknown.join(", ")}`); process.exit(2); }
  FIELDS.splice(0, FIELDS.length, ...FIELDS.filter((f) => ONLY.includes(`${f.model}.${f.field}`)));
}

const cls = (v) => (v === undefined ? "ABSENT" : v === null ? "NULL" : v === false ? "false" : v === true ? "true" : "set");
const pgCls = (v) => (v === null ? "NULL" : v === false ? "false" : v === true ? "true" : "set");
const hex = (v) => (v && typeof v.toHexString === "function" ? v.toHexString() : String(v));

const mongoModels = new Map(MongoPrisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const pgModels = new Map(pgClientModule.Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));

const report = {
  note: "COMPUTED by scripts/m2/measure-isset-fields.mjs. Nothing here is read off the migrator's source: each figure is a count of documents and of the rows they became.",
  takenAt: new Date().toISOString(),
  mongo: MONGO,
  postgresDatabases: PG_DBS,
  fields: [],
};
let stop = 0;
let cannot = 0;

const mongo = new MongoClient(MONGO, { serverSelectionTimeoutMS: 8000 });
await mongo.connect();
const mdb = mongo.db();
const pgs = new Map();
for (const db of PG_DBS) {
  const c = new pgClientModule.PrismaClient({ datasourceUrl: `${PG_BASE}/${db}` });
  await c.$queryRawUnsafe("select 1");
  pgs.set(db, c);
}

for (const spec of FIELDS) {
  const mm = mongoModels.get(spec.model);
  const pm = pgModels.get(spec.model);
  const entry = { ...spec, source: null, postgres: {}, verdict: null, why: [] };
  report.fields.push(entry);
  const mf = mm && mm.fields.find((f) => f.name === spec.field);
  const pf = pm && pm.fields.find((f) => f.name === spec.field);
  if (!mf || !pf) {
    entry.verdict = "CANNOT-ANSWER";
    entry.why.push("the model or the field is not in both schemas");
    cannot++;
    continue;
  }
  const coll = mm.dbName || mm.name;
  const key = mf.dbName || mf.name;
  const table = pm.dbName || pm.name;
  const column = pf.dbName || pf.name;
  entry.collection = `${coll}.${key}`;
  entry.column = `${table}.${column}`;
  entry.postgresSchema = { nullable: !pf.isRequired, prismaDefault: pf.hasDefaultValue ? pf.default : null };

  const docs = await mdb.collection(coll).find({}, { projection: { [key]: 1 } }).toArray();
  const byLegacy = new Map();
  const counts = {};
  for (const d of docs) {
    const c = cls(d[key]);
    counts[c] = (counts[c] || 0) + 1;
    byLegacy.set(hex(d._id), c);
  }
  entry.source = { documents: docs.length, ...counts };

  let measuredSomewhere = 0;
  for (const [db, c] of pgs) {
    const exists = await c.$queryRawUnsafe(
      "select column_default, is_nullable from information_schema.columns where table_schema='public' and table_name=$1 and column_name=$2",
      table,
      column,
    );
    if (exists.length === 0) {
      entry.postgres[db] = "the table or column is not in this database";
      continue;
    }
    const rows = await c.$queryRawUnsafe(`select legacy_id, "${column}" as v from "${table}"`);
    const cross = {};
    let notFromSource = 0;
    const seen = new Set();
    for (const r of rows) {
      const src = byLegacy.get(r.legacy_id);
      if (src === undefined) {
        notFromSource++;
        continue;
      }
      seen.add(r.legacy_id);
      const k = `${src} -> ${pgCls(r.v)}`;
      cross[k] = (cross[k] || 0) + 1;
    }
    entry.postgres[db] = {
      rows: rows.length,
      databaseDefault: exists[0].column_default,
      databaseNullable: exists[0].is_nullable,
      sourceToColumn: cross,
      rowsWithNoSourceDocument: notFromSource,
      sourceDocumentsWithNoRow: docs.length - seen.size,
    };
    if (seen.size === 0) continue;
    measuredSomewhere++;
    const n = (k) => cross[k] || 0;
    const bad = (k, why) => {
      if (n(k) > 0) entry.why.push(`${db}: ${n(k)} x "${k}" - ${why}`);
    };
    if (spec.need === "null") {
      for (const t of ["set", "false", "true"]) bad(`ABSENT -> ${t}`, "an absent field became a value, so `{ f: null }` would lose the row");
      for (const t of ["set", "false", "true"]) bad(`NULL -> ${t}`, "a null became a value");
      for (const s of ["set", "false", "true"]) bad(`${s} -> NULL`, "a VALUE became NULL, so `{ f: null }` newly selects a row MongoDB excludes");
    } else {
      const absentTo = spec.need === "false" ? "false" : "NULL";
      for (const t of ["NULL", "false", "true", "set"]) if (t !== absentTo) bad(`ABSENT -> ${t}`, `an absent field must land as ${absentTo} for this translation`);
      for (const t of ["NULL", "true", "set"]) bad(`false -> ${t}`, "a false did not stay false");
      for (const t of ["NULL", "false", "set"]) bad(`true -> ${t}`, "a true did not stay true");
      for (const t of ["false", "true", "set"]) bad(`NULL -> ${t}`, "an explicit null did not stay NULL");
    }
  }
  if (spec.need === "false-or-null" && (counts.NULL || 0) > 0) {
    entry.why.push(`the source holds ${counts.NULL} EXPLICIT null(s): MongoDB's notTrue excludes them and the port's null arm would select them`);
  }
  if (measuredSomewhere === 0) {
    entry.verdict = "CANNOT-ANSWER";
    entry.why.push("no named PostgreSQL database holds a row of this table that came from this source, so what the import writes was not observed");
    cannot++;
    continue;
  }
  // A CLEAN OVER NOTHING IS NOT CLEAN. The state the translation rests on is ABSENT; a source with
  // no document lacking the field never exercised what the import writes for it.
  const observed = (state) => Object.values(entry.postgres).some((m) => typeof m === "object" && Object.keys(m.sourceToColumn).some((k) => k.startsWith(`${state} -> `)));
  entry.observed = { ABSENT: observed("ABSENT"), NULL: observed("NULL") };
  if (entry.why.length > 0) {
    entry.verdict = "STOP";
    stop++;
  } else if (!entry.observed.ABSENT) {
    entry.verdict = "NOT-OBSERVED";
    entry.why.push("no source document lacks this field, so what the import writes for an absent one was never exercised here");
    cannot++;
  } else entry.verdict = "CLEAN";
}

report.verdict = stop > 0 ? "STOP" : cannot > 0 ? "CANNOT-ANSWER" : "CLEAN";
report.exitCode = stop > 0 ? 1 : cannot > 0 ? 2 : 0;
report.counts = { clean: report.fields.filter((f) => f.verdict === "CLEAN").length, stop, cannotAnswer: cannot };
fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
for (const f of report.fields) {
  const cols = Object.entries(f.postgres).filter(([, m]) => typeof m === "object" && m.rows > 0).map(([db, m]) => `${db}=${JSON.stringify(m.sourceToColumn)}`).join(" ");
  console.log(`${f.verdict.padEnd(13)} ${f.model}.${f.field} (${f.need})  source=${JSON.stringify(f.source)}  ${cols}  ${f.why.join("; ")}`);
}
await mongo.close();
for (const c of pgs.values()) await c.$disconnect();
process.exit(stop > 0 ? 1 : cannot > 0 ? 2 : 0);
