#!/usr/bin/env node
/*
 * Reports-tie rerun (ticket 58 precedent, 2 Dec 2026; extended on PR #51 review, 3 Dec) - THE
 * MEASUREMENT BEHIND THE rent-collection TIE RULE AND THE stock-valuation NO-SORT-RULE DECISION,
 * taken on the lane's own copies, never on the shared fixture.
 *
 * WHAT IS MEASURED HERE (everything this file prints as a result is computed from the two
 * databases it names; the one cited-not-measured fact is labeled CITED):
 *   1. rent-collection, the invoice read (orderBy periodStartDate desc ALONE): per side, does the
 *      same query repeat in place? How many rows tie on periodStartDate, on dueDate (the row's
 *      `date`), and on the JOINT (dueDate, periodStartDate) key that justifies the widened
 *      tiesBy ["date", "source", "month"] (month = calendarMonthKey(periodStartDate), the row's
 *      image of periodStartDate; source is constant "invoice" for these rows)?
 *   2. CROSS-ARM: the two sides' sequences compared directly, PostgreSQL ids mapped through
 *      legacy_id - as (a) the raw sequence and (b) the sequence of (dueDate, periodStartDate)
 *      groups, each group as a set. (a) unequal with (b) equal is exactly "only the order INSIDE
 *      a joint tie differs".
 *   3. rent-collection, the orphan-payment read: row count and paidAt ties (0 rows in this
 *      fixture, measured, which is why the resolve-id rule declares Invoice alone).
 *   4. stock-valuation: items tied on (kind, name) per side - the final tiebreak
 *      (stock-valuation-rules.ts:161) is the item's own id and only engages inside such a tie.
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
/* The sequence of CONSECUTIVE key groups, each group's members as a SORTED set - the tiedOrder
 * image: two sides agree on this exactly when they agree up to order inside tied groups. */
const groupedSeq = (ids, keys) => {
  const out = [];
  let members = [];
  for (let i = 0; i < ids.length; i++) {
    members.push(ids[i]);
    if (i + 1 === ids.length || keys[i + 1] !== keys[i]) {
      out.push(members.sort().join(","));
      members = [];
    }
  }
  return out.join("\n");
};

const mongo = new MongoClient(mongoUrl);
await mongo.connect();
const db = mongo.db(mongoDb);
const pg = new PrismaClient({ datasources: { db: { url: pgUrl } } });

try {
  console.log(`MEASURED AGAINST: MongoDB ${mongoUrl} db ${mongoDb}; PostgreSQL ${pgUrl.replace(/\/\/.*@/, "//<redacted>@")}`);
  console.log("");

  // ---- 1. rent-collection: the invoice read, per side ----------------------------------------
  console.log("== rent-collection: invoices, orderBy periodStartDate desc ALONE (the handler's own read) ==");
  const invQ = () => db.collection("Invoice").find({}, { projection: { _id: 1, periodStartDate: 1, dueDate: 1 } }).sort({ periodStartDate: -1 }).toArray();
  const [mi1, mi2] = [await invQ(), await invQ()];
  console.log(`MongoDB run 1 vs run 2, same query on the same unchanged copy: ${seq(mi1) === seq(mi2) ? "SAME sequence" : "DIFFERENT sequence - tied rows MOVED between two runs"} (${mi1.length} rows)`);
  console.log(`MongoDB ties on periodStartDate: ${JSON.stringify(tieCount(mi1, (r) => String(r.periodStartDate)))}`);
  console.log(`MongoDB ties on dueDate (= the row's \`date\`): ${JSON.stringify(tieCount(mi1, (r) => String(r.dueDate)))}`);
  console.log(`MongoDB ties on the JOINT (dueDate, periodStartDate): ${JSON.stringify(tieCount(mi1, (r) => String(r.dueDate) + "\u0000" + String(r.periodStartDate)))}`);

  const pgInvQ = () => pg.invoice.findMany({ orderBy: { periodStartDate: "desc" }, select: { id: true, legacyId: true, periodStartDate: true, dueDate: true } });
  const [pi1, pi2] = [await pgInvQ(), await pgInvQ()];
  console.log(`PostgreSQL run 1 vs run 2, same query on the same unchanged database: ${seq(pi1) === seq(pi2) ? "SAME sequence" : "DIFFERENT sequence - tied rows MOVED between two runs"} (${pi1.length} rows)`);
  console.log(`PostgreSQL ties on periodStartDate: ${JSON.stringify(tieCount(pi1, (r) => String(r.periodStartDate)))}`);
  console.log(`PostgreSQL ties on dueDate (= the row's \`date\`): ${JSON.stringify(tieCount(pi1, (r) => String(r.dueDate)))}`);
  console.log(`PostgreSQL ties on the JOINT (dueDate, periodStartDate): ${JSON.stringify(tieCount(pi1, (r) => String(r.dueDate) + "\u0000" + String(r.periodStartDate)))}`);
  console.log("");

  // ---- 2. CROSS-ARM: the same ordered read, PostgreSQL mapped through legacy_id --------------
  console.log("== rent-collection CROSS-ARM: MongoDB sequence vs PostgreSQL sequence mapped through legacy_id ==");
  const unmapped = pi1.filter((r) => !r.legacyId).length;
  if (unmapped > 0) console.log(`CANNOT COMPARE CLEANLY: ${unmapped} PostgreSQL row(s) carry no legacy_id`);
  const mIds = mi1.map((r) => String(r._id));
  const pIds = pi1.map((r) => String(r.legacyId));
  console.log(`raw sequences (every position): ${mIds.join("\n") === pIds.join("\n") ? "IDENTICAL" : "DIFFERENT - the two engines order the same rows differently"}`);
  const jointKey = (r) => String(r.dueDate) + "\u0000" + String(r.periodStartDate);
  const mGrouped = groupedSeq(mIds, mi1.map(jointKey));
  const pGrouped = groupedSeq(pIds, pi1.map(jointKey));
  console.log(`sequences of (dueDate, periodStartDate) groups, each group as a set: ${mGrouped === pGrouped ? "IDENTICAL - every cross-arm order difference is INSIDE a joint tie" : "DIFFERENT - the arms disagree beyond joint-tie order"}`);
  console.log("");

  // ---- 3. rent-collection: the orphan-payment read --------------------------------------------
  console.log("== rent-collection: orphan financial payments, orderBy paidAt desc ALONE ==");
  const payQ = () => db.collection("FinancialPayment").find({ invoiceId: null }, { projection: { _id: 1, paidAt: 1 } }).sort({ paidAt: -1 }).toArray();
  const [mp1, mp2] = [await payQ(), await payQ()];
  console.log(`MongoDB run 1 vs run 2: ${seq(mp1) === seq(mp2) ? "SAME sequence" : "DIFFERENT sequence"} (${mp1.length} rows)`);
  console.log(`MongoDB ties on paidAt: ${JSON.stringify(tieCount(mp1, (r) => String(r.paidAt)))}`);
  console.log("");

  console.log("NOTE ON WHAT THE ABOVE MEANS. A sequence that repeats IN PLACE is not a promised order: neither read names a tiebreak, so the order of rows tied on the named key is the engine's own. The cross-arm comparison above is this file's own measurement of whether the two engines agree over this data. CITED, not measured here: that PostgreSQL's tie order also differs between two from-nothing loads of byte-identical data is normalisation.ts's tiesBy note, measured on M2-core-manager-merged-1202; the parked passes' row differences are in the committed reports under M2-port66-followup-1202.");
  console.log("");

  // ---- 4. stock-valuation: items tied on (kind, name), per side --------------------------------
  console.log("== stock-valuation: items tied on (kind, name) - the final tiebreak is the item's OWN id (stock-valuation-rules.ts:161), whose spelling is engine-specific and only engages inside such a tie ==");
  const mSupplies = await db.collection("InventoryItem").find({}, { projection: { _id: 1, name: 1 } }).toArray();
  const mProducts = await db.collection("SaleProduct").find({}, { projection: { _id: 1, name: 1 } }).toArray();
  const mItems = [...mSupplies.map((s) => ({ k: "SUPPLY", n: s.name, id: String(s._id) })), ...mProducts.map((p) => ({ k: "SHOP_PRODUCT", n: p.name, id: String(p._id) }))];
  console.log(`MongoDB items ties on (kind, name): ${JSON.stringify(tieCount(mItems, (r) => r.k + "\u0000" + r.n))}`);
  const pSupplies = await pg.inventoryItem.findMany({ select: { id: true, name: true } });
  const pProducts = await pg.saleProduct.findMany({ select: { id: true, name: true } });
  const pItems = [...pSupplies.map((s) => ({ k: "SUPPLY", n: s.name, id: s.id })), ...pProducts.map((p) => ({ k: "SHOP_PRODUCT", n: p.name, id: p.id }))];
  console.log(`PostgreSQL items ties on (kind, name): ${JSON.stringify(tieCount(pItems, (r) => r.k + "\u0000" + r.n))}`);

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
  } else {
    console.log("No (kind, name) tie on either side: the items sort is total before the id tiebreak engages, so the two arms cannot disagree on item order over this data - which is why stock-valuation takes NO sort rule.");
  }
} finally {
  await mongo.close();
  await pg.$disconnect();
}
