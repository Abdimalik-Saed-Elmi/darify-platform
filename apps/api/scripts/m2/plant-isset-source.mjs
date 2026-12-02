#!/usr/bin/env node
/*
 * M2 `m2-isset-translation` - STEP 1's PLANT, IN A DATABASE.
 *
 * The lane fixture cannot answer step 1 for most fields: sukaan_b23_test holds, for example, 90
 * payments that all carry `fromSecurityDeposit: false` and none that lacks it, so "what does the
 * import write where MongoDB never wrote the field" was never exercised for that column.
 *
 * This copies a MongoDB database to a scratch SOURCE database and, for every measured field, makes
 * the first documents (by _id) of its collection hold each state the filter distinguishes:
 *   doc 1: the field REMOVED ($unset)      doc 2: the field an EXPLICIT null
 *   doc 3 / doc 4: a value (false / true for a Boolean; a date or a string otherwise)
 * Foreign keys get only the first two: a planted id would point at nothing.
 * The migrator is then run from that source into an EMPTIED PostgreSQL database, so every row is a
 * fresh insert, and measure-isset-fields.mjs reads what each state became.
 *
 * It asserts each plant landed BY VALUE (reads the document back) and prints the per-collection
 * state counts before and after, so the plant is seen to have moved them.
 *
 * Usage: node scripts/m2/plant-isset-source.mjs --url=<mongodb url, no db> --from=<db> --to=<db> --out=<json> [--only=Model.field,...]
 */
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const { MongoClient } = require("mongodb");
const { Prisma } = require("@prisma/client");

const flag = (n) => {
  const a = process.argv.find((x) => x.startsWith(`--${n}=`));
  return a ? a.slice(n.length + 3) : null;
};
const URL = flag("url");
const FROM = flag("from");
const TO = flag("to");
const OUT = flag("out");
if (!URL || !FROM || !TO || !OUT) {
  console.error("usage: --url= --from= --to= --out=");
  process.exit(2);
}

const WHEN = new Date("2026-01-15T00:00:00.000Z");
const PLANTS = [
  { model: "Expense", field: "cancelledAt", values: [WHEN] },
  { model: "FinancialPayment", field: "fromSecurityDeposit", values: [false, true] },
  { model: "FinancialPayment", field: "fromHoldingDeposit", values: [false, true], skipNull: true },
  { model: "Invoice", field: "isUtilityOnly", values: [false, true] },
  { model: "UtilityCharge", field: "invoiceId", values: [] },
  { model: "InventoryItem", field: "stockOpenedAt", values: [] },
  { model: "SaleProduct", field: "stockOpenedAt", values: [] },
  { model: "Account", field: "bookRef", values: ["assoc:planted"] },
  { model: "LedgerAccount", field: "bookRef", values: ["assoc:planted"] },
  { model: "JournalEntry", field: "bookRef", values: ["assoc:planted"] },
  { model: "JournalLine", field: "bookRef", values: ["assoc:planted"] },
  { model: "ExpenseCategory", field: "ledgerAccountId", values: [] },
  // M2 ticket 59 (inline isSet port): units-of-measure.service.ts baseUnitNotSet, shop-account.service.ts
  // NOT_VOIDED_SALE (status is an enum: both values planted), reservation-link.service.ts NOT_USED /
  // NOT_REVOKED, seed.ts assignStarterTrialToCompanies.
  { model: "SaleProduct", field: "baseUnitId", values: [] },
  { model: "InventoryItem", field: "baseUnitId", values: [] },
  { model: "PosSale", field: "status", values: ["COMPLETED", "VOIDED"] },
  { model: "ReservationLink", field: "usedAt", values: [WHEN] },
  { model: "ReservationLink", field: "revokedAt", values: [WHEN] },
  { model: "Company", field: "currentPlanId", values: [] },
];
// --only=Model.field,... plants a subset (a lane whose model set holds only those); absent = all.
const ONLY = (flag("only") || "").split(",").filter(Boolean);
if (ONLY.length) {
  const unknown = ONLY.filter((k) => !PLANTS.some((p) => `${p.model}.${p.field}` === k));
  if (unknown.length) {
    console.error(`--only names an unplanted field: ${unknown.join(", ")}`);
    process.exit(2);
  }
  PLANTS.splice(0, PLANTS.length, ...PLANTS.filter((p) => ONLY.includes(`${p.model}.${p.field}`)));
}

const models = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const cls = (v) => (v === undefined ? "ABSENT" : v === null ? "NULL" : v === false ? "false" : v === true ? "true" : "set");
const census = async (c, key) => {
  const out = {};
  for (const d of await c.find({}, { projection: { [key]: 1 } }).toArray()) out[cls(d[key])] = (out[cls(d[key])] || 0) + 1;
  return out;
};

const client = new MongoClient(URL, { serverSelectionTimeoutMS: 8000 });
await client.connect();
const from = client.db(FROM);
const to = client.db(TO);
await to.dropDatabase();
let copied = 0;
for (const { name } of await from.listCollections().toArray()) {
  const docs = await from.collection(name).find({}).toArray();
  if (docs.length) await to.collection(name).insertMany(docs);
  else await to.createCollection(name);
  copied += docs.length;
}

const report = { note: "WRITTEN by scripts/m2/plant-isset-source.mjs", from: FROM, to: TO, documentsCopied: copied, plants: [] };
let failed = 0;
for (const p of PLANTS) {
  const m = models.get(p.model);
  const f = m.fields.find((x) => x.name === p.field);
  const coll = to.collection(m.dbName || m.name);
  const key = f.dbName || f.name;
  const before = await census(coll, key);
  const ids = (await coll.find({}, { projection: { _id: 1 } }).sort({ _id: 1 }).limit(4).toArray()).map((d) => d._id);
  const wanted = [{ state: "ABSENT" }, ...(p.skipNull ? [] : [{ state: "NULL", value: null }]), ...p.values.map((v) => ({ state: cls(v), value: v }))];
  const done = [];
  for (let i = 0; i < wanted.length && i < ids.length; i += 1) {
    const w = wanted[i];
    if (w.state === "ABSENT") await coll.updateOne({ _id: ids[i] }, { $unset: { [key]: "" } });
    else await coll.updateOne({ _id: ids[i] }, { $set: { [key]: w.value } });
    const back = await coll.findOne({ _id: ids[i] });
    const landed = w.state === "ABSENT" ? !(key in back) : key in back && cls(back[key]) === w.state;
    if (!landed) failed += 1;
    done.push({ _id: String(ids[i]), planted: w.state, landedByValue: landed });
  }
  const after = await census(coll, key);
  report.plants.push({ model: p.model, field: p.field, before, after, documents: done, note: p.skipNull ? "NO explicit null is planted here: Prisma's notTrue translation for this column is exact only while none exists, and that is measured on the unplanted source" : undefined });
  console.log(`${p.model}.${p.field}: before ${JSON.stringify(before)} after ${JSON.stringify(after)}`);
}
report.verdict = failed === 0 ? "PLANTED" : "FAIL";
fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
await client.close();
process.exit(failed === 0 ? 0 : 1);
