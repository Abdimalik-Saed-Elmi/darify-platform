/**
 * Phase 0 step 9: every cached count against its real count (ADR-040 H10; known-bugs row 16).
 *
 * Read-only. Lists, for the database it is pointed at, each stored counter or derived cache next
 * to the value recomputed from the records it summarises, and the rows where the two disagree.
 * Disagreements are REPORTED, never corrected (ADR-040 H10; ADR-049 D14): the golden master
 * faithfully preserves them, and the point is to know about them.
 *
 * Caches checked (stored value -> how the real value is computed):
 *   Building.totalUnits          -> count of live Units of the Building
 *   Building.floors              -> count of distinct floorNumber among live Units
 *   Unit.status                  -> Occupancy derived from the Unit's active Lease (utils/occupancy.ts)
 *   RentalProfile.status         -> the same, after the move (step 9)
 *   Ownership.occupancyType      -> the same, on each active live Ownership
 *   Invoice.paidAmount / balance -> sum of its live FinancialPayments / totalAmount - that sum
 *   OwnerInvoice.paidAmount / balance / unitCount -> sum of its uncancelled payments / lines count
 *   RentSchedule.paidAmount      -> (reported as stored only: allocation is per Invoice, not per schedule)
 *   Account.balance              -> balanceAfter of the Account's latest AccountTransaction
 *   SmsBatch.recipientCount      -> count of its SmsMessages
 *   DocumentNumberCounter        -> highest issued number of that kind and period (Tier 2 floor rules)
 *   PosSaleCounter.lastNumber    -> highest numeric saleNumber of the Company
 *
 * Usage (a local harness mongod only; refuses anything else):
 *   GM_MONGO_PORT=<port> npx ts-node -r tsconfig-paths/register --transpile-only scripts/phase0-step9-cached-counts.ts [--json <file>]
 */
import fs from "fs";
import { MongoClient, type Db, ObjectId } from "mongodb";
import { assertHarnessUrl, harnessDatabaseUrl } from "./golden-master/local-mongo";
import { deriveOccupancy, ownershipOccupancyCache, unitStatusCache } from "../src/utils/occupancy";
import { invoiceFloorPart, receiptFloorPart } from "../src/lib/counter-floor-survey";

type Row = { id: string; label: string; stored: unknown; real: unknown };
export type CacheCheck = { cache: string; realIs: string; rows: number; disagreements: Row[] };
export type CachedCountReport = { database: string; checks: CacheCheck[] };

const oid = (v: unknown) => (v instanceof ObjectId ? v.toHexString() : String(v));
const eq = (a: unknown, b: unknown) => (a ?? null) === (b ?? null) || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-9);

async function activeLeaseByUnit(db: Db): Promise<Map<string, { occupantType: string }>> {
  const leases = await db
    .collection("Lease")
    .find({ status: "ACTIVE", isDeleted: false }, { projection: { unitId: 1, occupantType: 1, startDate: 1 } })
    .sort({ startDate: -1 })
    .toArray();
  const out = new Map<string, { occupantType: string }>();
  for (const l of leases) {
    const u = oid(l.unitId);
    if (!out.has(u)) out.set(u, { occupantType: String(l.occupantType) });
  }
  return out;
}

export async function cachedCountReport(db: Db): Promise<CachedCountReport> {
  const checks: CacheCheck[] = [];
  const check = (cache: string, realIs: string, rows: Row[]) =>
    checks.push({ cache, realIs, rows: rows.length, disagreements: rows.filter((r) => !eq(r.stored, r.real)) });

  const buildings = await db.collection("Building").find({}, { projection: { name: 1, totalUnits: 1, floors: 1, isDeleted: 1 } }).toArray();
  const units = await db.collection("Unit").find({}, { projection: { buildingId: 1, unitNumber: 1, floorNumber: 1, status: 1, isDeleted: 1, companyId: 1 } }).toArray();
  const liveUnitsByBuilding = new Map<string, typeof units>();
  for (const u of units) {
    if (u.isDeleted) continue;
    const b = oid(u.buildingId);
    liveUnitsByBuilding.set(b, [...(liveUnitsByBuilding.get(b) ?? []), u]);
  }
  const bName = new Map(buildings.map((b) => [oid(b._id), String(b.name)]));
  const unitLabel = (u: Record<string, unknown>) => `${bName.get(oid(u.buildingId)) ?? "?"} ${u.unitNumber}`;

  check(
    "Building.totalUnits",
    "count of live Units of the Building",
    buildings.map((b) => ({ id: oid(b._id), label: String(b.name), stored: b.totalUnits ?? null, real: (liveUnitsByBuilding.get(oid(b._id)) ?? []).length })),
  );
  check(
    "Building.floors",
    "count of distinct floorNumber among live Units",
    buildings.map((b) => ({
      id: oid(b._id),
      label: String(b.name),
      stored: b.floors ?? null,
      real: new Set((liveUnitsByBuilding.get(oid(b._id)) ?? []).map((u) => u.floorNumber)).size,
    })),
  );

  const active = await activeLeaseByUnit(db);
  check(
    "Unit.status",
    "unitStatusCache(deriveOccupancy(active Lease))",
    units.map((u) => ({ id: oid(u._id), label: unitLabel(u), stored: u.status, real: unitStatusCache(deriveOccupancy(active.get(oid(u._id)))) })),
  );
  const profiles = await db.collection("pm_rental_profiles").find({}, { projection: { unitId: 1, status: 1 } }).toArray();
  const unitById = new Map(units.map((u) => [oid(u._id), u]));
  check(
    "RentalProfile.status",
    "unitStatusCache(deriveOccupancy(active Lease)) (no rows before the move)",
    profiles.map((p) => {
      const u = unitById.get(oid(p.unitId));
      return { id: oid(p._id), label: u ? unitLabel(u) : `unit ${oid(p.unitId)}`, stored: p.status, real: unitStatusCache(deriveOccupancy(active.get(oid(p.unitId)))) };
    }),
  );
  const ownerships = await db.collection("Ownership").find({ isActive: true, isDeleted: false }, { projection: { unitId: 1, occupancyType: 1 } }).toArray();
  check(
    "Ownership.occupancyType (active, live)",
    "ownershipOccupancyCache(deriveOccupancy(active Lease of the Unit))",
    ownerships.map((o) => {
      const u = unitById.get(oid(o.unitId));
      return { id: oid(o._id), label: u ? unitLabel(u) : `unit ${oid(o.unitId)}`, stored: o.occupancyType, real: ownershipOccupancyCache(deriveOccupancy(active.get(oid(o.unitId)))) };
    }),
  );

  const invoices = await db.collection("Invoice").find({}, { projection: { invoiceNumber: 1, totalAmount: 1, paidAmount: 1, balance: 1, companyId: 1 } }).toArray();
  const payments = await db.collection("FinancialPayment").find({ isDeleted: false }, { projection: { invoiceId: 1, amount: 1, receiptNumber: 1, companyId: 1 } }).toArray();
  const paidByInvoice = new Map<string, number>();
  for (const p of payments) if (p.invoiceId) paidByInvoice.set(oid(p.invoiceId), (paidByInvoice.get(oid(p.invoiceId)) ?? 0) + Number(p.amount));
  check(
    "Invoice.paidAmount",
    "sum of amount of its live FinancialPayments",
    invoices.map((i) => ({ id: oid(i._id), label: String(i.invoiceNumber), stored: i.paidAmount, real: paidByInvoice.get(oid(i._id)) ?? 0 })),
  );
  check(
    "Invoice.balance",
    "totalAmount - sum of amount of its live FinancialPayments",
    invoices.map((i) => ({ id: oid(i._id), label: String(i.invoiceNumber), stored: i.balance, real: Number(i.totalAmount) - (paidByInvoice.get(oid(i._id)) ?? 0) })),
  );

  const ownerInvoices = await db.collection("OwnerInvoice").find({}, { projection: { invoiceNumber: 1, totalAmount: 1, paidAmount: 1, balance: 1, unitCount: 1 } }).toArray();
  const oiPayments = await db.collection("OwnerInvoicePayment").find({ isCancelled: false }, { projection: { ownerInvoiceId: 1, amount: 1 } }).toArray();
  const oiLines = await db.collection("OwnerInvoiceLine").find({}, { projection: { ownerInvoiceId: 1 } }).toArray();
  const oiPaid = new Map<string, number>();
  for (const p of oiPayments) oiPaid.set(oid(p.ownerInvoiceId), (oiPaid.get(oid(p.ownerInvoiceId)) ?? 0) + Number(p.amount));
  const oiLineCount = new Map<string, number>();
  for (const l of oiLines) oiLineCount.set(oid(l.ownerInvoiceId), (oiLineCount.get(oid(l.ownerInvoiceId)) ?? 0) + 1);
  check(
    "OwnerInvoice.paidAmount",
    "sum of amount of its uncancelled OwnerInvoicePayments",
    ownerInvoices.map((i) => ({ id: oid(i._id), label: String(i.invoiceNumber ?? i._id), stored: i.paidAmount, real: oiPaid.get(oid(i._id)) ?? 0 })),
  );
  check(
    "OwnerInvoice.balance",
    "totalAmount - sum of amount of its uncancelled OwnerInvoicePayments",
    ownerInvoices.map((i) => ({ id: oid(i._id), label: String(i.invoiceNumber ?? i._id), stored: i.balance, real: Number(i.totalAmount) - (oiPaid.get(oid(i._id)) ?? 0) })),
  );
  check(
    "OwnerInvoice.unitCount",
    "count of its OwnerInvoiceLines",
    ownerInvoices.map((i) => ({ id: oid(i._id), label: String(i.invoiceNumber ?? i._id), stored: i.unitCount, real: oiLineCount.get(oid(i._id)) ?? 0 })),
  );

  const accounts = await db.collection("Account").find({}, { projection: { name: 1, balance: 1 } }).toArray();
  const txs = await db.collection("AccountTransaction").find({}, { projection: { accountId: 1, balanceAfter: 1, createdAt: 1 } }).sort({ createdAt: -1, _id: -1 }).toArray();
  const lastBalance = new Map<string, number>();
  for (const t of txs) if (!lastBalance.has(oid(t.accountId))) lastBalance.set(oid(t.accountId), Number(t.balanceAfter));
  check(
    "Account.balance",
    "balanceAfter of the Account's latest AccountTransaction (0 when it has none)",
    accounts.map((a) => ({ id: oid(a._id), label: String(a.name), stored: a.balance, real: lastBalance.get(oid(a._id)) ?? 0 })),
  );

  const batches = await db.collection("SmsBatch").find({}, { projection: { recipientCount: 1 } }).toArray();
  const msgs = await db.collection("SmsMessage").find({ batchId: { $ne: null } }, { projection: { batchId: 1 } }).toArray();
  const msgCount = new Map<string, number>();
  for (const m of msgs) msgCount.set(oid(m.batchId), (msgCount.get(oid(m.batchId)) ?? 0) + 1);
  check(
    "SmsBatch.recipientCount",
    "count of its SmsMessages",
    batches.map((b) => ({ id: oid(b._id), label: oid(b._id), stored: b.recipientCount, real: msgCount.get(oid(b._id)) ?? 0 })),
  );

  const counters = await db.collection("DocumentNumberCounter").find({}).toArray();
  const maxIssued = new Map<string, number>();
  const note = (companyId: unknown, kind: string, part: { period: string; seq: number } | null) => {
    if (!part) return;
    const k = `${oid(companyId)}|${kind}|${part.period}`;
    maxIssued.set(k, Math.max(maxIssued.get(k) ?? 0, part.seq));
  };
  for (const i of invoices) note(i.companyId, "INVOICE", invoiceFloorPart(i.invoiceNumber));
  const allPayments = await db.collection("FinancialPayment").find({}, { projection: { receiptNumber: 1, companyId: 1 } }).toArray();
  for (const p of allPayments) note(p.companyId, "RECEIPT", receiptFloorPart(p.receiptNumber));
  check(
    "DocumentNumberCounter.lastNumber",
    "highest number issued in that kind and period (Tier 2 floor rules; deleted rows included)",
    counters.map((c) => ({ id: oid(c._id), label: `${c.kind} ${c.period}`, stored: c.lastNumber, real: maxIssued.get(`${oid(c.companyId)}|${c.kind}|${c.period}`) ?? 0 })),
  );

  const posCounters = await db.collection("PosSaleCounter").find({}).toArray();
  const sales = await db.collection("PosSale").find({}, { projection: { companyId: 1, saleNumber: 1 } }).toArray();
  const maxSale = new Map<string, number>();
  for (const s of sales) {
    const n = Number(String(s.saleNumber).replace(/\D+/g, ""));
    if (Number.isFinite(n)) maxSale.set(oid(s.companyId), Math.max(maxSale.get(oid(s.companyId)) ?? 0, n));
  }
  check(
    "PosSaleCounter.lastNumber",
    "highest numeric part of the Company's PosSale.saleNumber",
    posCounters.map((c) => ({ id: oid(c._id), label: oid(c.companyId), stored: c.lastNumber, real: maxSale.get(oid(c.companyId)) ?? 0 })),
  );

  const schedules = await db.collection("RentSchedule").find({ isDeleted: false }, { projection: { paidAmount: 1, expectedAmount: 1, status: 1 } }).toArray();
  checks.push({
    cache: "RentSchedule.paidAmount",
    realIs: `stored only: ${schedules.length} live schedules, ${schedules.filter((s) => Number(s.paidAmount) > 0).length} with paidAmount > 0; allocation is recorded per Invoice, so there is no independent real count to compare`,
    rows: schedules.length,
    disagreements: [],
  });

  return { database: db.databaseName, checks };
}

export function formatCachedCountReport(r: CachedCountReport): string {
  const lines = [`cached counts on ${r.database}`];
  for (const c of r.checks) {
    lines.push(`  ${c.cache}: ${c.rows} rows, ${c.disagreements.length} disagree  (real = ${c.realIs})`);
    for (const d of c.disagreements.slice(0, 50)) lines.push(`    - ${d.label}: stored ${JSON.stringify(d.stored)}, real ${JSON.stringify(d.real)}`);
    if (c.disagreements.length > 50) lines.push(`    ... ${c.disagreements.length - 50} more`);
  }
  return lines.join("\n");
}

if (require.main === module) {
  (async () => {
    const url = process.env.GM_DATABASE_URL || harnessDatabaseUrl();
    assertHarnessUrl(url);
    const mc = new MongoClient(url);
    try {
      await mc.connect();
      const report = await cachedCountReport(mc.db());
      console.log(formatCachedCountReport(report));
      const i = process.argv.indexOf("--json");
      if (i > 0) fs.writeFileSync(process.argv[i + 1], JSON.stringify(report, null, 2) + "\n");
    } finally {
      await mc.close();
    }
  })().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
