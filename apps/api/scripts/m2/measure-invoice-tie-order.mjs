#!/usr/bin/env node
/*
 * TICKET 72: WHAT ORDER DOES MONGODB RETURN WITHIN AN `invoiceDate` TIE, AND CAN ANY DETERMINISTIC
 * SECOND KEY REPRODUCE IT ON BOTH ARMS?
 *
 * `listInvoices` (src/controller/admin/financial/InvoiceController.ts:260) is
 * `orderBy: { invoiceDate: "desc" }` with NO second key, over `skip`/`take`, and `invoiceDate` is a
 * DAY. This probe is ticket 72's acceptance criterion 1, taken BEFORE a key is chosen, on the method
 * of PR #43 / ticket 58 (`measure-staff-building-order.mjs`): measure first, choose second.
 *
 * It answers three questions, each with its own field:
 *
 *   1. IS MONGO'S WITHIN-TIE ORDER STABLE?  The list is read N times exactly the way Prisma's
 *      MongoDB connector runs a findMany with an orderBy and a skip/take (an aggregate whose stages
 *      are $match, $sort, $skip, $limit), plus once through find().sort(), plus the four paged
 *      shapes the comparator actually requests. `stableAcrossReads` is per company.
 *
 *   2. DOES ANY CANDIDATE KEY REPRODUCE IT?  For every candidate second key (_id asc/desc,
 *      createdAt asc/desc, invoiceNumber asc/desc, $natural) the rows are re-sorted in this process
 *      by [invoiceDate desc, candidate] and compared with Mongo's observed sequence. `tiesOnKey`
 *      says whether the candidate still leaves two rows tied inside an invoiceDate group - a
 *      candidate that reproduces the order but is not a total order has not fixed anything.
 *
 *   3. IS THAT ORDER A PROPERTY OF THE DATA, OR OF THE PHYSICAL LAYOUT?  (--layout-control) The
 *      matched documents are inserted into two scratch collections of a scratch database, the first
 *      in _id ASCENDING order and the second in _id DESCENDING order - the same documents, the same
 *      indexes (none), a different insertion order - and the SAME $sort pipeline is run against
 *      both. If the two outputs disagree, MongoDB's within-tie order is the scan order of the
 *      collection and NOT a property of the data: no ORDER BY key can "preserve" it, and the fix is
 *      a deterministic key chosen for both arms, declared as an intentional behaviour change.
 *      This is the same question the financial-manager unpark answered for the PostgreSQL arm
 *      (M2-financial-manager-unpark-1203/README.md section 1: "PostgreSQL breaks the tie by
 *      physical row layout"), asked of the reference arm.
 *
 * WRITES: with --layout-control it creates, fills and DROPS a scratch database (default
 * `t72_tie_layout_control`, --scratch-db=) on the SAME mongod. Never the database under measurement:
 * the probe refuses if the scratch name equals it. Without --layout-control it is find, aggregate
 * and explain only, which is what makes it safe against the read-only fixture source on 27017.
 *
 * EXIT CODE IS THE VERDICT:
 *   0 = every company's order was stable across all reads AND at least one candidate reproduced it
 *       for every company with no residual tie on its key (the order is reproducible by a key)
 *   1 = measured, and that is NOT so (the JSON says which: unstable reads, or no candidate)
 *   2 = could not answer
 * Usage: node scripts/m2/measure-invoice-tie-order.mjs <mongoUrl> <db> [reads=12] [--layout-control] [--scratch-db=NAME]
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { MongoClient } = require("mongodb");

const argv = process.argv.slice(2);
const flags = argv.filter((a) => a.startsWith("--"));
const pos = argv.filter((a) => !a.startsWith("--"));
const [url, dbName, readsArg] = pos;
if (!url || !dbName) { console.error("usage: <mongoUrl> <db> [reads] [--layout-control] [--scratch-db=NAME]"); process.exit(2); }
const READS = Number(readsArg ?? 12);
const LAYOUT = flags.includes("--layout-control");
const SCRATCH = (flags.find((f) => f.startsWith("--scratch-db=")) ?? "--scratch-db=t72_tie_layout_control").split("=")[1];
if (LAYOUT && SCRATCH === dbName) { console.error("the scratch database may not be the database under measurement"); process.exit(2); }

const hex = (v) => (v && typeof v === "object" && typeof v.toHexString === "function" ? v.toHexString() : String(v));
const keyOf = (v) => (v instanceof Date ? v.toISOString() : v == null ? "\u0000null" : String(v));
const seq = (rows) => rows.map((r) => hex(r._id));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The handler's own where clause, minus the manager building scope (the scope narrows the set, it
// does not change which order the engine returns): isDeleted false and status not CANCELLED, which
// is listInvoices' default tab (InvoiceController.ts, `where.status = { not: "CANCELLED" }`).
const liveMatch = (companyId) => ({ companyId, isDeleted: false, status: { $ne: "CANCELLED" } });
// Prisma's MongoDB connector runs a findMany(orderBy, skip, take) as an aggregate: $match, $sort,
// $skip, $limit. The probe runs the same stages.
const pipeline = (match, skip, limit) => [
  { $match: match },
  { $sort: { invoiceDate: -1 } },
  ...(skip ? [{ $skip: skip }] : []),
  ...(limit ? [{ $limit: limit }] : []),
];

const client = new MongoClient(url, { directConnection: true });
let exitCode = 2;
try {
  await client.connect();
  const db = client.db(dbName);
  const inv = db.collection("Invoice");
  const companies = await inv
    .aggregate([{ $match: { isDeleted: false, status: { $ne: "CANCELLED" } } }, { $group: { _id: "$companyId", n: { $sum: 1 } } }, { $sort: { n: -1, _id: 1 } }])
    .toArray();

  const out = [];
  const layout = [];
  for (const c of companies) {
    const companyId = c._id;
    const match = liveMatch(companyId);
    const rows = await inv.find(match).toArray();
    if (rows.length < 2) continue;

    // 1. stability: N reads of the full list, the connector's own pipeline
    const reads = [];
    for (let i = 0; i < READS; i++) reads.push(seq(await inv.aggregate(pipeline(match)).toArray()));
    const observed = reads[0];
    const distinct = [...new Set(reads.map((r) => JSON.stringify(r)))];
    const viaFind = seq(await inv.find(match).sort({ invoiceDate: -1 }).toArray());

    // the four paged shapes the comparator requests (default limit 50, then 5+5), each read twice:
    // a $sort followed by a $limit can take a different (top-K) plan from a full sort
    const paged = {};
    for (const [name, skip, limit] of [["default_50", 0, 50], ["page2_50", 50, 50], ["page1_5", 0, 5], ["page2_5", 5, 5]]) {
      const a = seq(await inv.aggregate(pipeline(match, skip, limit)).toArray());
      const b = seq(await inv.aggregate(pipeline(match, skip, limit)).toArray());
      paged[name] = { ids: a, repeatAgrees: same(a, b), agreesWithFullSortSlice: same(a, observed.slice(skip, skip + limit)) };
    }

    const plan = await inv.aggregate(pipeline(match, 0, 50)).explain("queryPlanner");
    const planJson = JSON.stringify(plan);
    const stage = planJson.match(/"indexName":"([^"]+)"/)?.[1] ?? (planJson.includes("COLLSCAN") ? "COLLSCAN" : "?");

    // 2. candidates, each re-sorted in this process by [invoiceDate desc, candidate]
    const natural = seq(await inv.find(match).hint({ $natural: 1 }).toArray());
    const naturalRank = new Map(natural.map((h, i) => [h, i]));
    const cand = {
      idAsc: { field: "_id", dir: 1 },
      idDesc: { field: "_id", dir: -1 },
      createdAtAsc: { field: "createdAt", dir: 1 },
      createdAtDesc: { field: "createdAt", dir: -1 },
      invoiceNumberAsc: { field: "invoiceNumber", dir: 1 },
      invoiceNumberDesc: { field: "invoiceNumber", dir: -1 },
      natural: { field: null, dir: 1 },
    };
    const byTwoKeys = (spec) =>
      [...rows]
        .sort((a, b) => {
          const da = a.invoiceDate instanceof Date ? a.invoiceDate.getTime() : 0;
          const dbb = b.invoiceDate instanceof Date ? b.invoiceDate.getTime() : 0;
          if (da !== dbb) return dbb - da; // invoiceDate DESC
          if (spec.field === null) return naturalRank.get(hex(a._id)) - naturalRank.get(hex(b._id));
          const ka = keyOf(a[spec.field]);
          const kb = keyOf(b[spec.field]);
          return ka < kb ? -spec.dir : ka > kb ? spec.dir : 0;
        })
        .map((r) => hex(r._id));

    // tie groups of the ONLY order by key, and whether a candidate is a total order inside them
    const groups = new Map();
    for (const r of rows) {
      const k = keyOf(r.invoiceDate);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    const tieGroups = [...groups.entries()].filter(([, g]) => g.length > 1);
    const tiesOnKey = (spec) =>
      spec.field === null
        ? false
        : tieGroups.some(([, g]) => new Set(g.map((r) => keyOf(r[spec.field]))).size < g.length);

    const candidates = Object.fromEntries(
      Object.entries(cand).map(([name, spec]) => {
        const s = byTwoKeys(spec);
        return [name, { reproduces: same(s, observed), tiesOnKey: tiesOnKey(spec), firstDivergesAt: same(s, observed) ? null : s.findIndex((x, i) => x !== observed[i]) }];
      }),
    );

    out.push({
      companyId: hex(companyId),
      rows: rows.length,
      plan: stage,
      invoiceDateGroups: groups.size,
      tieGroups: tieGroups.length,
      rowsInTieGroups: tieGroups.reduce((n, [, g]) => n + g.length, 0),
      largestTieGroup: tieGroups.reduce((n, [, g]) => Math.max(n, g.length), 0),
      // a boundary is INSIDE a tie group when the row before it and the row after it share invoiceDate
      pageBoundariesInsideATieGroup: Object.fromEntries(
        [50, 5, 10].filter((b) => b < rows.length).map((b) => {
          const dateOf = (h) => keyOf(rows.find((r) => hex(r._id) === h)?.invoiceDate);
          return [`after row ${b}`, dateOf(observed[b - 1]) === dateOf(observed[b])];
        }),
      ),
      stableAcrossReads: distinct.length === 1,
      distinctOrders: distinct.length,
      findAgreesWithAggregate: same(viaFind, observed),
      paged,
      naturalEqualsObserved: same(natural, observed),
      candidates,
      observed,
      tieGroupDetail: tieGroups.map(([k, g]) => ({
        invoiceDate: k,
        n: g.length,
        observedWithinTie: observed.filter((h) => g.some((r) => hex(r._id) === h)),
        idAscWithinTie: g.map((r) => hex(r._id)).sort(),
        createdAtDistinct: new Set(g.map((r) => keyOf(r.createdAt))).size === g.length,
        invoiceNumberDistinct: new Set(g.map((r) => keyOf(r.invoiceNumber))).size === g.length,
        members: g.map((r) => ({ id: hex(r._id), invoiceNumber: r.invoiceNumber, createdAt: keyOf(r.createdAt) })),
      })),
    });

    // 3. the layout control: the same documents, a different insertion order, the same $sort
    if (LAYOUT) {
      const sdb = client.db(SCRATCH);
      const asc = [...rows].sort((a, b) => (hex(a._id) < hex(b._id) ? -1 : 1));
      const desc = [...asc].reverse();
      const results = {};
      for (const [name, docs] of [["insertedIdAsc", asc], ["insertedIdDesc", desc]]) {
        const coll = sdb.collection(`${name}_${hex(companyId)}`);
        await coll.drop().catch(() => {});
        await coll.insertMany(docs.map((d) => ({ ...d })));
        results[name] = {
          naturalOrder: seq(await coll.find(match).hint({ $natural: 1 }).toArray()),
          sorted: seq(await coll.aggregate(pipeline(match)).toArray()),
          sortedAgain: seq(await coll.aggregate(pipeline(match)).toArray()),
        };
      }
      layout.push({
        companyId: hex(companyId),
        insertionOrderChangedTheSortOutput: !same(results.insertedIdAsc.sorted, results.insertedIdDesc.sorted),
        eachStableOnItsOwnLayout: same(results.insertedIdAsc.sorted, results.insertedIdAsc.sortedAgain) && same(results.insertedIdDesc.sorted, results.insertedIdDesc.sortedAgain),
        ascSortedEqualsItsNatural: same(results.insertedIdAsc.sorted, results.insertedIdAsc.naturalOrder),
        descSortedEqualsItsNatural: same(results.insertedIdDesc.sorted, results.insertedIdDesc.naturalOrder),
        ascSortedEqualsMeasuredDbOrder: same(results.insertedIdAsc.sorted, observed),
        descSortedEqualsMeasuredDbOrder: same(results.insertedIdDesc.sorted, observed),
        insertedIdAscSorted: results.insertedIdAsc.sorted,
        insertedIdDescSorted: results.insertedIdDesc.sorted,
      });
      await sdb.dropDatabase();
    }
  }

  const names = ["idAsc", "idDesc", "createdAtAsc", "createdAtDesc", "invoiceNumberAsc", "invoiceNumberDesc", "natural"];
  const summary = Object.fromEntries(
    names.map((n) => [n, {
      reproducesEveryCompany: out.length > 0 && out.every((o) => o.candidates[n].reproduces),
      isATotalOrderEverywhere: out.length > 0 && out.every((o) => !o.candidates[n].tiesOnKey),
      reproduced: out.filter((o) => o.candidates[n].reproduces).length,
      of: out.length,
    }]),
  );
  const stable = out.length > 0 && out.every((o) => o.stableAcrossReads);
  const reproducible = names.some((n) => summary[n].reproducesEveryCompany && summary[n].isATotalOrderEverywhere);
  const verdict = stable && reproducible ? "PASS" : "FAIL";
  process.stdout.write(
    JSON.stringify(
      {
        ticket: 72,
        probe: "mongodb's within-invoiceDate-tie order for listInvoices",
        mongoUrl: String(url).replace(/:\/\/[^/@:]+:[^/@]*@/, "://***:***@"),
        db: dbName,
        readsPerCompany: READS,
        layoutControl: LAYOUT,
        companiesMeasured: out.length,
        stableAcrossReads: stable,
        reproducibleByADeterministicKey: reproducible,
        summary,
        verdict,
        layoutControlResults: LAYOUT ? layout : "not run (pass --layout-control)",
        companies: out,
      },
      null,
      2,
    ) + "\n",
  );
  exitCode = verdict === "PASS" ? 0 : 1;
} catch (e) {
  console.error(String(e?.stack ?? e));
  exitCode = 2;
}
await client.close().catch(() => {});
process.exit(exitCode);
