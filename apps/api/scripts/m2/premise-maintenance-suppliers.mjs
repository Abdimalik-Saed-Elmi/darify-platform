#!/usr/bin/env node
/*
 * M2 lane `m2-maintenance-suppliers` (ticket 51) - WHAT DID EACH ROUTE COMPARE: DATA, OR AN EMPTY PREMISE?
 * (premise-owner-tenant-financials.mjs's shape, this lane's routes.)
 *
 * PR #24's lesson: a route whose fixture rows are 0 compares empty answers, and that is "reached on an
 * empty premise", never "identical on data". The comparator report carries no bodies, so this counts,
 * on the MongoDB side's own database and PER PRINCIPAL the plan asks as, the rows each route reads,
 * using the route's own filter (isDeleted false; the manager's StaffAssignment buildings; the owner's
 * active Ownership units OR his own reports; the tenant's own reports).
 *
 *   node scripts/m2/premise-maintenance-suppliers.mjs     (env: M2_MONGO_URL, AB_MONGO_DB)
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
const s = (v) => (v == null ? "" : String(v));
const all = (c, q = {}) => db.collection(c).find(q).toArray();
const users = (await all("User")).filter((u) => u.isDeleted !== true).sort((a, b) => s(a.email).localeCompare(s(b.email)));
const requests = (await all("MaintenanceRequest")).filter((r) => r.isDeleted === false);
const usages = await all("InventoryUsage");
const expenses = await all("Expense");
const draws = await all("StockBatchDraw");

console.log(`database ${DB}`);
console.log(
  `whole-table rows: MaintenanceRequest(isDeleted=false)=${requests.length} Supplier=${(await all("Supplier")).length} ` +
    `SupplierBill=${(await all("SupplierBill")).length} SupplierPayment=${(await all("SupplierPayment")).length} ` +
    `BulkUtilityBill=${(await all("BulkUtilityBill")).length} BulkUtilityBillPayment=${(await all("BulkUtilityBillPayment")).length} ` +
    `JournalLine(supplierId set)=${(await all("JournalLine")).filter((l) => l.supplierId).length} ` +
    `Reservation=${(await all("pm_reservations")).length} ReservationEvent=${(await all("pm_reservation_events")).length} ` +
    `PmBuildingAttachment=${(await all("pm_building_attachments")).length}`,
);
for (const r of requests) {
  const u = usages.filter((x) => s(x.maintenanceRequestId) === s(r._id));
  const e = expenses.filter((x) => s(x.maintenanceRequestId) === s(r._id));
  const d = draws.filter((x) => u.some((y) => s(y._id) === s(x.sourceId)));
  const reporter = users.find((x) => s(x._id) === s(r.reportedById));
  console.log(
    `request ${s(r._id)} building=${s(r.buildingId)} unit=${s(r.unitId) || "-"} reportedBy=${reporter ? reporter.role : "?"}: ` +
      `InventoryUsage=${u.length} StockBatchDraw=${d.length} Expense=${e.length} (cancelled ${e.filter((x) => x.cancelledAt).length})`,
  );
}
const att = await all("pm_building_attachments");
for (const b of (await all("Building")).sort((x, y) => s(x._id).localeCompare(s(y._id))))
  console.log(`building ${s(b._id)}: PmBuildingAttachment=${att.filter((a) => s(a.buildingId) === s(b._id)).length}`);

const assignments = await all("StaffAssignment");
for (const m of users.filter((x) => x.role === "MANAGER")) {
  const mine = assignments.filter((a) => s(a.userId) === s(m._id) && a.isActive !== false && a.isDeleted !== true).map((a) => s(a.buildingId));
  console.log(`manager ${s(m.email)}: buildings=${mine.length} MaintenanceRequest in scope=${requests.filter((r) => mine.includes(s(r.buildingId))).length}`);
}
const tenants = await all("Tenant");
for (const t of users.filter((x) => x.role === "TENANT")) {
  const row = tenants.find((x) => s(x.userId) === s(t._id) && x.isDeleted !== true);
  console.log(`tenant ${s(t.email)}: Tenant row=${row ? "yes" : "no"} MaintenanceRequest reported by him=${requests.filter((r) => s(r.reportedById) === s(t._id)).length}`);
}
const ownerships = await all("Ownership");
for (const o of users.filter((x) => x.role === "PROPERTY_OWNER")) {
  const units = ownerships.filter((w) => s(w.ownerId) === s(o._id) && w.isDeleted === false && w.isActive === true).map((w) => s(w.unitId));
  const visible = requests.filter((r) => s(r.reportedById) === s(o._id) || (r.unitId && units.includes(s(r.unitId))));
  console.log(`owner ${s(o.email)}: active owned units=${units.length} MaintenanceRequest visible=${visible.length}`);
}
await client.close();
process.exit(0);
