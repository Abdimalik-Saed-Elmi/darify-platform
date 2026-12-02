#!/usr/bin/env node
/*
 * Reports-tie rerun (ticket 58 precedent, 2 Dec 2026) - THE MEASUREMENT BEHIND THE TWO TIE RULES,
 * taken on the lane's own copies, never on the shared fixture.
 *
 * Question 1 (rent-collection): is each engine's order of rows tied on the handler's sort key
 * engine-arbitrary? The handler sorts rows in JS by `date` desc alone
 * (rent-collection-report.service.ts:246) over an invoice read ordered by periodStartDate desc
 * alone and an orphan-payment read ordered by paidAt desc alone. So this runs each source read
 * TWICE on each side and reports (a) whether the sequence repeats in place, and (b) how many rows
 * share a sort-key value - a tie that exists is the thing the rule absorbs.
 *
 * Question 2 (stock-valuation): the items sort's final tiebreak is the item's own id
 * (stock-valuation-rules.ts:161), whose spelling is engine-specific. So this counts items tied on
 * (kind, name) on each side, and shows that the id-ordered sequence of a tied group differs
 * between the two sides' id spellings by construction.
 *
 * Environment: M2_MONGO_URL, M2_MONGO_DB (the lane's MongoDB side), AB_POSTGRES_URL (the lane's
 * PostgreSQL side). Output: plain text, committed next to the pass reports. Exit 0 = measured,
 * 2 = could not answer. THIS IS A MEASUREMENT, NOT A GATE.
 */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(API, "package.json"));
const { PrismaClient } = require(path.join(API, "node_modules", ".prisma", "client-postgres"));

const mongoUrl = process.env.M2_MONGO_URL;
const mongoDb = process.env.M2_MONGO_DB;
const pgUrl = process.env.AB_POSTGRES_URL;
if (!mongoUrl || !mongoDb || !pgUrl) {
  console.error("CANNOT ANSWER: M2_MONGO_URL, M2_MONGO_DB and AB_POSTGRES_URL are required");
  process.exit(2);
}

const seq = (rows) => rows.map((r) => String(r._id ?? r.id)).join("\n");
const tieCount = (rows, keyOf) => {
  const byKey = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    byKey.set(k, (byKey.get(k) ?? 0) + 1);
  }
  const groups = [...byKey.values()].filter((n) => n >= 2);
  return { rows: rows.length, distinctKeys: byKey.size, tiedGroups: groups.length, rowsInTies: groups.reduce((a, b) => a + b, 0) };
};

const mongo = new MongoClient(mongoUrl);
await mongo.connect();
const db = mongo.db(mongoDb);
const pg = new PrismaClient({ datasources: { db: { url: pgUrl } } });

try {
  console.log(`MEASURED AGAINST: MongoDB ${mongoUrl} db ${mongoDb}; PostgreSQL ${pgUrl.replace(/\/\/.*@/, "//<redacted>@")}`);
  console.log("");

  // ---- rent-collection: the two source reads, twice per side --------------------------------
  console.log("== rent-collection: invoices, orderBy periodStartDate desc ALONE (the handler's own read) ==");
  const invQ = () => db.collection("Invoice").find({}, { projection: { _id: 1, periodStartDate: 1, dueDate: 1 } }).sort({ periodStartDate: -1 }).toArray();
  const [mi1, mi2] = [await invQ(), await invQ()];
  console.log(`MongoDB run 1 vs run 2, same query on the same unchanged copy: ${seq(mi1) === seq(mi2) ? "SAME sequence" : "DIFFERENT sequence - tied rows MOVED between two runs"} (${mi1.length} rows)`);
  const miTies = tieCount(mi1, (r) => String(r.periodStartDate));
  console.log(`MongoDB ties on periodStartDate: ${JSON.stringify(miTies)}`);
  const miDateTies = tieCount(mi1, (r) => String(r.dueDate));
  console.log(`MongoDB ties on dueDate (= the row's \`date\`): ${JSON.stringify(miDateTies)}`);

  const pgInvQ = () => pg.invoice.findMany({ orderBy: { periodStartDate: "desc" }, select: { id: true, periodStartDate: true, dueDate: true } });
  const [pi1, pi2] = [await pgInvQ(), await pgInvQ()];
  console.log(`PostgreSQL run 1 vs run 2, same query on the same unchanged database: ${seq(pi1) === seq(pi2) ? "SAME sequence" : "DIFFERENT sequence - tied rows MOVED between two runs"} (${pi1.length} rows)`);
  const piTies = tieCount(pi1, (r) => String(r.periodStartDate));
  console.log(`PostgreSQL ties on periodStartDate: ${JSON.stringify(piTies)}`);
  console.log("NOTE: a sequence that repeats IN PLACE is not a promised order. Neither read names a tiebreak, so the order of tied rows is the engine's own; PostgreSQL's differs between two from-nothing loads of byte-identical data (normalisation.ts, tiesBy note, measured on M2-core-manager-merged-1202), and the two engines order the same tied rows differently - which is exactly what the parked pass reports show at /data/rows/N/*.");
  console.log("");

  console.log("== rent-collection: orphan financial payments, orderBy paidAt desc ALONE ==");
  const payQ = () => db.collection("FinancialPayment").find({ invoiceId: null }, { projection: { _id: 1, paidAt: 1 } }).sort({ paidAt: -1 }).toArray();
  const [mp1, mp2] = [await payQ(), await payQ()];
  console.log(`MongoDB run 1 vs run 2: ${seq(mp1) === seq(mp2) ? "SAME sequence" : "DIFFERENT sequence"} (${mp1.length} rows)`);
  console.log(`MongoDB ties on paidAt: ${JSON.stringify(tieCount(mp1, (r) => String(r.paidAt)))}`);
  console.log("");

  // ---- the composed rows' tie key: `date` = dueDate (invoice rows) / paidAt (orphan rows) ----
  const dateKeys = [...mi1.map((r) => new Date(r.dueDate).toISOString()), ...mp1.map((r) => new Date(r.paidAt).toISOString())];
  const composed = tieCount(dateKeys.map((d) => ({ _id: d })), (r) => r._id);
  console.log(`== rent-collection: the COMPOSED rows' tie key \`date\` (dueDate | paidAt): ${JSON.stringify(composed)} ==`);
  console.log("");

  // ---- stock-valuation: items tied on (kind, name), per side --------------------------------
  console.log("== stock-valuation: items tied on (kind, name) - the final tiebreak is the item's OWN id (stock-valuation-rules.ts:161), whose spelling is engine-specific ==");
  const mSupplies = await db.collection("InventoryItem").find({}, { projection: { _id: 1, name: 1 } }).toArray();
  const mProducts = await db.collection("SaleProduct").find({}, { projection: { _id: 1, name: 1 } }).toArray();
  const mItems = [...mSupplies.map((s) => ({ k: "SUPPLY", n: s.name, id: String(s._id) })), ...mProducts.map((p) => ({ k: "SHOP_PRODUCT", n: p.name, id: String(p._id) }))];
  console.log(`MongoDB items ties on (kind, name): ${JSON.stringify(tieCount(mItems, (r) => r.k + "\u0000" + r.n))}`);
  const pSupplies = await pg.inventoryItem.findMany({ select: { id: true, name: true } });
  const pProducts = await pg.saleProduct.findMany({ select: { id: true, name: true } });
  const pItems = [...pSupplies.map((s) => ({ k: "SUPPLY", n: s.name, id: s.id })), ...pProducts.map((p) => ({ k: "SHOP_PRODUCT", n: p.name, id: p.id }))];
  console.log(`PostgreSQL items ties on (kind, name): ${JSON.stringify(tieCount(pItems, (r) => r.k + "\u0000" + r.n))}`);

  // One tied group, both sides, ordered by each side's own id spelling: the order differs by construction.
  const groups = new Map();
  for (const i of mItems) {
    const k = i.k + "\u0000" + i.n;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  }
  const tied = [...groups.entries()].find(([, v]) => v.length >= 2);
  if (tied) {
    const [k, members] = tied;
    const pgMembers = pItems.filter((i) => i.k + "\u0000" + i.n === k);
    console.log(`Example tied group "${k.replace("\u0000", " / ")}" (${members.length} member(s)):`);
    console.log(`  MongoDB side, ordered by its own id:    ${members.map((m) => m.id).sort().join(", ")}`);
    console.log(`  PostgreSQL side, ordered by its own id: ${pgMembers.map((m) => m.id).sort().join(", ")}`);
    console.log("  The two orders are over DIFFERENT id spellings, so the tied group's sequence cannot agree across arms; outside ties the (kind, name) order is identical on both sides (same comparator code, same names).");
  } else {
    console.log("No (kind, name) tie found on the MongoDB side.");
  }
} finally {
  await mongo.close();
  await pg.$disconnect();
}
