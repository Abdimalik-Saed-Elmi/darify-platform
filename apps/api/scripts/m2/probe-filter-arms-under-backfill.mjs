#!/usr/bin/env node
/*
 * TICKET 78 - WHICH FILTER SHAPES THE BACKFILL CHANGES THE ANSWER OF, measured per shape.
 *
 * THIS FILE MODELS THE PRE-FIX ARMS, AND THAT IS NOW ITS ONLY JOB. It restates the arm shapes as
 * MongoDB queries rather than importing the helper, which is what let it FIND cause F16 - and it
 * is also why it must not be read as a measurement of the helper as it stands. The review's
 * finding 4: no committed artifact measured the FIXED helper, so the judge reported
 * `filterArmsTheBackfillBROKE` forever while exiting 0. The helper as it stands is measured by
 * scripts/m2/probe-helper-arms-live.ts, which imports it and hands its where-clause to the real
 * generated Prisma client; this file is kept, unchanged in behaviour, as the HISTORICAL RED
 * CONTROL that names what the old arms did.
 *
 * The ticket's premise is that the backfill makes MongoDB and PostgreSQL agree because an absent
 * field becomes an explicit null and `{ field: null }` then matches on both. That is true of the
 * `nullOrUnset` shape. It is NOT true of the `notTrue` shape, and this probe is what says so:
 *
 *   nullOrUnset  MongoDB  OR [ { f: null }, { f: { isSet: false } } ]   PostgreSQL  OR [ { f: null } ]
 *   notTrue      MongoDB  OR [ { f: false }, { f: { isSet: false } } ]  PostgreSQL  OR [ { f: false }, { f: null } ]
 *
 * After the backfill an absent field holds an explicit null. MongoDB's `notTrue` has NO null arm:
 * `{ f: false }` does not match null and `{ f: { isSet: false } }` does not match a field that is
 * present. So every document the backfill normalised DROPS OUT of a `notTrue` filter on MongoDB,
 * while PostgreSQL's arm matches it. utils/mongo-filters.ts already says this in a comment about
 * `FinancialPayment.fromHoldingDeposit` - "exact only while no document holds an explicit null" -
 * and the backfill is what makes every one of them hold one.
 *
 * Prisma's `isSet: false` compiles to `$exists: false` and `{ f: null }` to `$eq: null`, so each
 * shape is measured here as the MongoDB query it compiles to, against one database, per field.
 *
 *   node scripts/m2/probe-filter-arms-under-backfill.mjs <mongoUrl> <db> <label> [out.json]
 *
 * Reads only. Verdict is the exit code: 0 measured, 2 could not answer.
 */
import { writeFileSync } from "node:fs";
import { MongoClient } from "mongodb";

const [url, dbName, label, outJson] = process.argv.slice(2);
if (!url || !dbName || !label) { console.error("usage: <mongoUrl> <db> <label> [out.json]"); process.exit(2); }

/* The fields utils/mongo-filters.ts filters through a helper, with the helper each one uses and
 * the collection it lives in. A `notTrue` row is the interesting one. */
const SITES = [
  { coll: "FinancialPayment", field: "fromHoldingDeposit", helper: "notTrue", callers: "collected-income.service.ts:33, platform-report.service.ts:43/67/148" },
  { coll: "FinancialPayment", field: "fromSecurityDeposit", helper: "notTrue", callers: "deposit-settlement.service.ts:166, collected-income.service.ts:33, platform-report.service.ts:43/67/148" },
  { coll: "Invoice", field: "isUtilityOnly", helper: "notTrue", callers: "invoice.service.ts:40, rent-schedule.service.ts:251/319, utility-charge.service.ts:508" },
  { coll: "Expense", field: "cancelledAt", helper: "nullOrUnset", callers: "notCancelled(), the expense money paths" },
  { coll: "Ownership", field: "endDate", helper: "plain : null", callers: "occupancy.service.ts:229, mandate.service.ts:267, auto-invoice.service.ts:72, bulk-invoice-generate.service.ts:240" },
  { coll: "Unit", field: "propertyId", helper: "plain : null", callers: "the occupancy reports" },
];

const client = new MongoClient(url);
try {
  await client.connect();
  const db = client.db(dbName);
  const rows = [];
  for (const s of SITES) {
    const c = db.collection(s.coll);
    const total = await c.countDocuments();
    const absent = await c.countDocuments({ [s.field]: { $exists: false } });
    const explicitNull = await c.countDocuments({ [s.field]: { $exists: true, $eq: null } });
    /* The two engines' arms, each as the MongoDB query the Prisma filter compiles to. */
    const mongoArm = s.helper === "notTrue"
      ? await c.countDocuments({ $or: [{ [s.field]: false }, { [s.field]: { $exists: false } }] })
      : s.helper === "nullOrUnset"
        ? await c.countDocuments({ $or: [{ [s.field]: { $exists: true, $eq: null } }, { [s.field]: { $exists: false } }] })
        : await c.countDocuments({ [s.field]: { $exists: true, $eq: null } });
    const postgresArm = s.helper === "notTrue"
      ? await c.countDocuments({ $or: [{ [s.field]: false }, { [s.field]: null }] })
      : await c.countDocuments({ [s.field]: null });
    rows.push({ site: `${s.coll}.${s.field}`, helper: s.helper, callers: s.callers, total, absent, explicitNull, mongoArmMatches: mongoArm, postgresArmMatches: postgresArm, enginesAgree: mongoArm === postgresArm });
  }
  const report = { verdict: "ARMS MEASURED", label, db: dbName, sitesDisagreeing: rows.filter((r) => !r.enginesAgree).length, sites: rows };
  const text = JSON.stringify(report, null, 1);
  if (outJson) writeFileSync(outJson, text); else console.log(text);
  console.error(`ARMS MEASURED (${label}): ${rows.filter((r) => !r.enginesAgree).length} of ${rows.length} sites have the two engines' arms disagreeing`);
  for (const r of rows) console.error(`  ${r.enginesAgree ? "agree  " : "DISAGREE"} ${r.site.padEnd(36)} ${r.helper.padEnd(12)} mongo=${r.mongoArmMatches} postgres=${r.postgresArmMatches} (total ${r.total}, absent ${r.absent}, explicitNull ${r.explicitNull})`);
  process.exit(0);
} catch (e) {
  console.error("PROBE CANNOT ANSWER: " + String(e.message || e).split(String.fromCharCode(10))[0]);
  process.exit(2);
} finally { await client.close().catch(() => {}); }
