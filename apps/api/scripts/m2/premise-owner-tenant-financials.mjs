#!/usr/bin/env node
/*
 * M2 lane `m2-owner-tenant-financials` - WHAT DID EACH ROUTE COMPARE: DATA, OR AN EMPTY PREMISE?
 *
 * PR #24's lesson: a route whose fixture rows are 0 compares empty answers, and that is "reached on an
 * empty premise", never "identical on data". The comparator report carries no bodies, so this counts,
 * on the MongoDB side's own database and PER PRINCIPAL the plan asks as, the rows each route reads.
 *
 *   node scripts/m2/premise-owner-tenant-financials.mjs     (env: M2_MONGO_URL, AB_MONGO_DB)
 *   exit 0 = measured; 2 = could not answer
 */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, "..", "..", "package.json"));
const { MongoClient } = require("mongodb");
const URL = process.env.M2_MONGO_URL;
const DB = process.env.AB_MONGO_DB;
if (!URL || !DB) {
  console.error("PREMISE CANNOT ANSWER: M2_MONGO_URL and AB_MONGO_DB must be set");
  process.exit(2);
}
let client;
try {
  client = new MongoClient(URL);
  await client.connect();
} catch (e) {
  console.error(`PREMISE CANNOT ANSWER: ${e.message}`);
  process.exit(2);
}
const db = client.db(DB);
const n = (c, q = {}) => db.collection(c).countDocuments(q);
const users = await db.collection("User").find({ isDeleted: { $ne: true } }).sort({ email: 1 }).toArray();

console.log(`database ${DB}`);
console.log(`whole-table rows: WaafiPayTransaction=${await n("waafipay_transactions")} CompanyPdfSettings=${await n("CompanyPdfSettings")} CompanyWaafiPaySettings=${await n("company_waafipay_settings")} UtilityBill=${await n("UtilityBill")}`);

for (const u of users.filter((x) => x.role === "TENANT")) {
  const t = await db.collection("Tenant").findOne({ userId: u._id, isDeleted: { $ne: true } });
  if (!t) continue;
  const inv = await n("Invoice", { tenantId: t._id, isDeleted: false });
  const pay = await n("FinancialPayment", { tenantId: t._id });
  const uc = await n("UtilityCharge", { tenantId: t._id });
  const wt = await n("waafipay_transactions", { tenantId: t._id });
  console.log(`tenant ${u.email}: Invoice(not deleted)=${inv} FinancialPayment=${pay} UtilityCharge=${uc} WaafiPayTransaction=${wt}`);
}
for (const u of users.filter((x) => x.role === "PROPERTY_OWNER")) {
  const oi = await n("OwnerInvoice", { ownerId: u._id });
  const op = await n("OwnerInvoicePayment", { ownerId: u._id });
  const own = await n("Ownership", { ownerId: u._id });
  const olt = await n("OwnerLedgerTransaction", { ownerId: u._id });
  console.log(`owner ${u.email}: OwnerInvoice=${oi} OwnerInvoicePayment=${op} Ownership=${own} OwnerLedgerTransaction=${olt}`);
}
for (const u of users.filter((x) => x.role === "MANAGER")) {
  const sa = await db.collection("StaffAssignment").find({ userId: u._id, isActive: { $ne: false }, isDeleted: { $ne: true } }).toArray();
  const b = sa.map((a) => a.buildingId);
  const inv = await n("Invoice", { buildingId: { $in: b } });
  const rs = await n("RentSchedule", {});
  const ex = await n("Expense", { buildingId: { $in: b } });
  console.log(`manager ${u.email}: buildings=${b.length} Invoice(in his buildings)=${inv} Expense(in his buildings)=${ex} RentSchedule(company)=${rs}`);
}
await client.close();
process.exit(0);
