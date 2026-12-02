#!/usr/bin/env node
/*
 * Ticket 58: WHAT ORDER DOES MONGODB GIVE resolveStaffBuildingIdsForUser, AND WHICH ORDER BY
 * REPRODUCES IT? (src/utils/staff-assignment.ts - a findMany with NO orderBy; the web session takes
 * buildingIds[0] as a manager's default building, AuthOptions.ts:368-369.)
 *
 * For every user with two or more live StaffAssignments (isDeleted false, isActive true) it reads
 * the rows N times the way Prisma's MongoDB connector does (an aggregate whose first stage is the
 * $match) and once with find(), records the winning plan, and compares Mongo's observed order with
 * each candidate deterministic order: createdAt ascending, _id ascending, buildingId ascending,
 * $natural (insertion) order. READ-ONLY: find, aggregate and explain only.
 *
 * EXIT CODE IS THE VERDICT: 0 = Mongo's order was stable across all N reads for every user AND at
 * least one candidate reproduced it for every user with no tie on its key; 1 = not (the JSON says
 * which); 2 = could not answer.
 * Usage: node scripts/m2/measure-staff-building-order.mjs <mongoUrl> <db> [reads=12]
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { MongoClient } = require("mongodb");

const [url, dbName, readsArg] = process.argv.slice(2);
if (!url || !dbName) { console.error("usage: <mongoUrl> <db> [reads]"); process.exit(2); }
const READS = Number(readsArg ?? 12);

const client = new MongoClient(url, { directConnection: true });
try {
  await client.connect();
  const sa = client.db(dbName).collection("StaffAssignment");
  const live = { isDeleted: false, isActive: true };
  const users = await sa.aggregate([{ $match: live }, { $group: { _id: "$userId", n: { $sum: 1 } } }, { $match: { n: { $gte: 2 } } }, { $sort: { _id: 1 } }]).toArray();
  const out = [];
  for (const u of users) {
    const match = { userId: u._id, ...live };
    const reads = [];
    for (let i = 0; i < READS; i++)
      reads.push((await sa.aggregate([{ $match: match }, { $project: { buildingId: 1 } }]).toArray()).map((r) => String(r.buildingId)));
    const viaFind = (await sa.find(match, { projection: { buildingId: 1 } }).toArray()).map((r) => String(r.buildingId));
    const plan = await sa.aggregate([{ $match: match }, { $project: { buildingId: 1 } }]).explain("queryPlanner");
    const stage = JSON.stringify(plan).match(/"indexName":"([^"]+)"/)?.[1] ?? (JSON.stringify(plan).includes("COLLSCAN") ? "COLLSCAN" : "?");
    const rows = await sa.find(match).toArray();
    const natural = (await sa.find(match).hint({ $natural: 1 }).toArray()).map((r) => String(r.buildingId));
    const by = (f) => [...rows].sort((a, b) => (a[f] < b[f] ? -1 : a[f] > b[f] ? 1 : 0)).map((r) => String(r.buildingId));
    // A Date is keyed by its full ISO instant: String(date) drops milliseconds and invents ties.
    const keyOf = (v) => (v instanceof Date ? v.toISOString() : String(v));
    const ties = (f) => new Set(rows.map((r) => keyOf(r[f]))).size < rows.length;
    const distinct = [...new Set(reads.map((r) => JSON.stringify(r)))];
    const observed = reads[0];
    const eq = (xs) => JSON.stringify(xs) === JSON.stringify(observed);
    out.push({
      userId: String(u._id), rows: rows.length, plan: stage,
      rowsDetail: rows.map((r) => ({ _id: String(r._id), buildingId: String(r.buildingId), createdAt: keyOf(r.createdAt) })),
      stableAcrossReads: distinct.length === 1, distinctOrders: distinct.length, findAgrees: eq(viaFind),
      observed,
      candidates: {
        createdAtAsc: { reproduces: eq(by("createdAt")), tiesOnKey: ties("createdAt") },
        idAsc: { reproduces: eq(by("_id")), tiesOnKey: false },
        buildingIdAsc: { reproduces: eq(by("buildingId")), tiesOnKey: ties("buildingId") },
        natural: { reproduces: eq(natural), tiesOnKey: false },
      },
    });
  }
  const names = ["createdAtAsc", "idAsc", "buildingIdAsc", "natural"];
  const summary = Object.fromEntries(names.map((n) => [n, { reproducesAll: out.every((o) => o.candidates[n].reproduces && !o.candidates[n].tiesOnKey), reproduced: out.filter((o) => o.candidates[n].reproduces).length }]));
  const stable = out.every((o) => o.stableAcrossReads);
  const verdict = out.length > 0 && stable && names.some((n) => summary[n].reproducesAll) ? "PASS" : "FAIL";
  process.stdout.write(JSON.stringify({ ticket: 58, db: dbName, readsPerUser: READS, usersWithTwoOrMore: out.length, stableAcrossReads: stable, summary, verdict, users: out }, null, 2) + "\n");
  await client.close();
  process.exit(verdict === "PASS" ? 0 : 1);
} catch (e) {
  console.error(String(e?.stack ?? e));
  process.exit(2);
}
