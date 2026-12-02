/* Ticket 63: are the GET /api/v1/global/audit-logs /data/(order) members tie-only? For each member of a
 * comparator report, reads each id's sort-key value from the lane's m2_aud_mongo.AuditLog and says whether
 * the two sides carry the same ids as a set and the same key value at every position.
 * Usage (from apps/api, lane mongod up on 27401): node scripts/m2/measure-order-ties-auth-audit.cjs <report.json> */
const { MongoClient } = require(process.cwd() + "/node_modules/mongodb");
(async () => {
  const j = require(process.argv[2]);
  const c = new MongoClient("mongodb://127.0.0.1:27401", { directConnection: true });
  await c.connect();
  const col = c.db("m2_aud_mongo").collection("AuditLog");
  const name = new Map((await col.find({}, { projection: { userName: 1, action: 1, entityType: 1 } }).toArray()).map((d) => [String(d._id), d]));
  const diffs = (j.differences.found || j.differences.list || j.differences).filter ? (j.differences.found || j.differences.list || j.differences) : Object.values(j.differences).flat();
  for (const d of diffs.filter((x) => x && x.pointer === "/data/(order)" && /audit-logs \|/.test(x.key))) {
    const key = /sortBy (\w+)/.exec(d.key)?.[1] ?? "?";
    const val = (id) => { const r = name.get(id); return r ? (r[key] === undefined ? null : r[key]) : "UNKNOWN"; };
    const L = d.left.map(val), Rr = d.right.map(val);
    const same = L.length === Rr.length && L.every((v, i) => v === Rr[i]);
    const setSame = JSON.stringify([...d.left].sort()) === JSON.stringify([...d.right].sort());
    console.log(`${d.key}\n   ${d.left.length} vs ${d.right.length} ids; same ids as a set: ${setSame}; ${key} value identical at every position: ${same}; distinct ${key} values: ${new Set(L.map(String)).size}`);
  }
  await c.close();
})();
