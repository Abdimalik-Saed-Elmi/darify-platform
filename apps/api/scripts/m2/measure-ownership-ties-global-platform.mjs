#!/usr/bin/env node
/*
 * M2 lane `m2-global-platform` (ticket 49) - THE TIE MEASUREMENT behind the ticket-58 (order) class on
 * GET /api/v1/property-owner/dashboard. READ-ONLY: one find on Ownership.
 *
 * getPropertyOwnerDashboard reads ownership.findMany({ where: { ownerId: <login>, companyId, isDeleted:
 * false, isActive: true }, orderBy: { startDate: "desc" } }) (PropertyOwnerController.ts). So the groups
 * that matter are PER OWNER LOGIN (ownerId) under that filter; for each, this prints how many rows share
 * each startDate. A startDate held by more than one row is a tie the ORDER BY does not break. The same
 * rows grouped by personId are printed too, because a person and a login are not the same grouping.
 *
 *   node scripts/m2/measure-ownership-ties-global-platform.mjs <mongoUri> <database>
 *   exit 0 = measured; 2 = could not answer.
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { MongoClient } = require("mongodb");

const [uri, dbName] = process.argv.slice(2);
if (!uri || !dbName) {
  console.error("usage: measure-ownership-ties-global-platform.mjs <mongoUri> <database>");
  process.exit(2);
}
const c = new MongoClient(uri);
try {
  await c.connect();
  const db = c.db(dbName);
  const all = await db.collection("Ownership").find({}).toArray();
  const users = new Map((await db.collection("User").find({}).toArray()).map((u) => [String(u._id), String(u.email)]));
  const scoped = all.filter((o) => o.isDeleted !== true && o.isActive !== false);
  console.log(`source: ${uri.replace(/(:\/\/[^:/@]+:)[^@]*@/, "$1***@")} database ${dbName}; measured ${new Date().toISOString()}`);
  console.log(`Ownership rows: ${all.length}; under the dashboard's filter (isDeleted false, isActive true): ${scoped.length}`);
  const report = (label, keyOf, nameOf) => {
    const groups = new Map();
    for (const o of scoped) {
      const k = keyOf(o);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(o);
    }
    console.log(`\nGROUPED BY ${label}: ${groups.size} group(s)`);
    let tiedGroups = 0;
    let tiedRows = 0;
    for (const [k, rows] of [...groups].sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0])))) {
      const byDate = new Map();
      for (const r of rows) {
        const d = r.startDate ? new Date(r.startDate).toISOString().slice(0, 10) : "(none)";
        byDate.set(d, (byDate.get(d) || 0) + 1);
      }
      const dist = [...byDate].sort((a, b) => b[0].localeCompare(a[0])).map(([d, n]) => `${d} x${n}`).join(", ");
      const ties = [...byDate.values()].filter((n) => n > 1);
      const t = ties.reduce((a, n) => a + n, 0);
      if (ties.length) tiedGroups++;
      tiedRows += t;
      console.log(`  ${nameOf(k).padEnd(40)} rows=${String(rows.length).padStart(2)}  startDate desc: ${dist}  rows in a tie: ${t}`);
    }
    console.log(`  => ${tiedGroups} of ${groups.size} group(s) contain a tie; ${tiedRows} of ${scoped.length} row(s) sit in a tie`);
  };
  report("ownerId (the dashboard's scope)", (o) => String(o.ownerId), (k) => users.get(String(k)) ?? String(k));
  report("personId (for comparison only)", (o) => String(o.personId), (k) => String(k));
  await c.close();
} catch (e) {
  console.error(`CANNOT ANSWER: ${e.message}`);
  process.exit(2);
}
