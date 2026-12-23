#!/usr/bin/env node
/*
 * TICKET 79, A SECOND DEFECT FOUND ON THE WAY (BROKEN-81-CAUSES F14, 5 December 2026).
 *
 * `ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX` (src/business/utility/bill-index.ts) is the unique index that
 * is supposed to refuse a SECOND LIVE UtilityBill for the same unit and period. Its
 * `partialFilterExpression` is:
 *
 *     { unitId: {$type:"objectId"}, billingPeriodStart: {$type:"date"},
 *       billingPeriodEnd: {$type:"date"}, isDeleted: false, isVoided: false }
 *
 * `UtilityBill` HAS NO `isDeleted` FIELD. It is not in schema.prisma, not in
 * schema.postgres.prisma, and nothing writes it. On MongoDB a partial filter clause `isDeleted:
 * false` is an EQUALITY, and an ABSENT field does not equal false - the same rule that makes
 * `{ field: null }` miss a missing field (ticket 78's whole defect class). So the partial filter
 * matches NO DOCUMENT, and a unique index over no documents refuses nothing.
 *
 * The SAME `isDeleted: false` is in the duplicate-detection `$match` at bill-index.ts:143, so the
 * invariant's own proof also looks at no documents and would answer "no duplicates" whatever the
 * collection holds. That is why no run has ever reported this.
 *
 * THIS IS MEASURED, NOT ARGUED, and on a database of its own so it cannot touch a lane:
 *
 *   ARM A - the index exactly as the code declares it. Insert a bill, then insert a SECOND bill
 *           with the same unitId and the same period. If the second insert SUCCEEDS the guard
 *           guards nothing.
 *   ARM B - the same index with `isDeleted: false` REMOVED from the partial filter, nothing else
 *           changed. The second insert must then be REFUSED (E11000). If it is, the clause is the
 *           whole cause and the fix is to drop it.
 *   ARM C - the duplicate-detection aggregation of bill-index.ts, run over a collection that holds
 *           the duplicate pair: with the `isDeleted: false` $match it must report 0 and without it
 *           must report the pair.
 *
 * Usage: node scripts/m2/measure-live-bill-index-guards-nothing.mjs --mongo=<url> --db=<name> --out=<json>
 * Exit: 0 the three arms answered and AGREE that the clause is the cause; 1 they do not; 2 cannot answer.
 */
import { MongoClient, ObjectId } from "mongodb";

const flag = (n) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : null; };
const URL = flag("mongo"), DB = flag("db"), OUT = flag("out");
if (!URL || !DB || !OUT) { console.error("usage: --mongo=<url> --db=<name> --out=<json>"); process.exit(2); }
const fs = await import("node:fs");

const DECLARED = {
  name: "one_live_bill_per_unit_period",
  key: { unitId: 1, billingPeriodStart: 1, billingPeriodEnd: 1 },
  unique: true,
  partialFilterExpression: {
    unitId: { $type: "objectId" }, billingPeriodStart: { $type: "date" }, billingPeriodEnd: { $type: "date" },
    isDeleted: false, isVoided: false,
  },
};
const WITHOUT_IS_DELETED = {
  ...DECLARED,
  name: "one_live_bill_per_unit_period_without_isdeleted",
  partialFilterExpression: {
    unitId: { $type: "objectId" }, billingPeriodStart: { $type: "date" }, billingPeriodEnd: { $type: "date" },
    isVoided: false,
  },
};

const UNIT = new ObjectId("6b79000000000000000079c1");
const START = new Date("2026-12-05T00:00:00.000Z"), END = new Date("2026-12-11T00:00:00.000Z");
// The bill shape the application writes: NO isDeleted key, exactly as schema.prisma declares it.
const bill = (n) => ({
  _id: new ObjectId(), billNumber: `F14-${n}`, issueDate: START, billingPeriodStart: START, billingPeriodEnd: END,
  previousReading: 0, currentReading: 10, unitsUsed: 10, ratePerUnit: 1, unitLabel: "KW", usageCost: 10,
  previousBalance: 0, totalAmount: 10, status: "DRAFT", isVoided: false, unitId: UNIT,
  utilityCompanyId: new ObjectId(), utilityCustomerId: new ObjectId(), parentCompanyId: new ObjectId(),
  createdAt: START, updatedAt: START,
});

const mc = new MongoClient(URL, { directConnection: true });
await mc.connect();
const report = { note: "COMPUTED by scripts/m2/measure-live-bill-index-guards-nothing.mjs. Every figure is an insert's own answer from the server, not a reading of the code.", url: URL.replace(/\/\/[^@]*@/, "//"), db: DB, arms: {} };
try {
  const db = mc.db(DB);
  const run = async (label, spec) => {
    const col = db.collection(`F14_${label}`);
    await col.drop().catch(() => {});
    const made = await db.command({ createIndexes: col.collectionName, indexes: [spec] });
    const first = bill(`${label}-1`);
    await col.insertOne(first);
    let second = { accepted: null, code: null, message: null };
    try {
      await col.insertOne(bill(`${label}-2`));
      second = { accepted: true, code: null, message: null };
    } catch (e) {
      second = { accepted: false, code: e.code ?? null, message: String(e.message).split("\n")[0] };
    }
    const docs = await col.countDocuments({});
    const firstBack = await col.findOne({ _id: first._id });
    return {
      indexName: spec.name,
      partialFilterExpression: spec.partialFilterExpression,
      indexCreated: made.numIndexesAfter > made.numIndexesBefore || made.note === "all indexes already exist",
      numIndexesBefore: made.numIndexesBefore, numIndexesAfter: made.numIndexesAfter,
      insertedBillCarriesAnIsDeletedKey: firstBack ? "isDeleted" in firstBack : null,
      secondIdenticalLiveBill: second,
      documentsInCollection: docs,
    };
  };
  report.arms.A_asDeclared = await run("A", DECLARED);
  report.arms.B_withoutIsDeletedClause = await run("B", WITHOUT_IS_DELETED);

  // ARM C: bill-index.ts's own duplicate-detection aggregation, over arm A's duplicate pair.
  const colA = db.collection("F14_A");
  const group = [
    { $group: { _id: { unitId: "$unitId", s: "$billingPeriodStart", e: "$billingPeriodEnd" }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
  ];
  const withClause = await colA.aggregate([
    { $match: { unitId: { $type: "objectId" }, billingPeriodStart: { $type: "date" }, billingPeriodEnd: { $type: "date" }, isDeleted: false, isVoided: false } },
    ...group,
  ]).toArray();
  const withoutClause = await colA.aggregate([
    { $match: { unitId: { $type: "objectId" }, billingPeriodStart: { $type: "date" }, billingPeriodEnd: { $type: "date" }, isVoided: false } },
    ...group,
  ]).toArray();
  report.arms.C_duplicateDetection = {
    documentsMatchedByTheCodesOwnMatch: await colA.countDocuments({ unitId: { $type: "objectId" }, billingPeriodStart: { $type: "date" }, billingPeriodEnd: { $type: "date" }, isDeleted: false, isVoided: false }),
    documentsMatchedWithoutTheIsDeletedClause: await colA.countDocuments({ unitId: { $type: "objectId" }, billingPeriodStart: { $type: "date" }, billingPeriodEnd: { $type: "date" }, isVoided: false }),
    duplicateGroupsReportedByTheCodesOwnPipeline: withClause.length,
    duplicateGroupsReportedWithoutTheIsDeletedClause: withoutClause.length,
  };

  const A = report.arms.A_asDeclared, B = report.arms.B_withoutIsDeletedClause, C = report.arms.C_duplicateDetection;
  const agree =
    A.secondIdenticalLiveBill.accepted === true &&
    B.secondIdenticalLiveBill.accepted === false && B.secondIdenticalLiveBill.code === 11000 &&
    C.documentsMatchedByTheCodesOwnMatch === 0 && C.documentsMatchedWithoutTheIsDeletedClause === 2 &&
    C.duplicateGroupsReportedByTheCodesOwnPipeline === 0 && C.duplicateGroupsReportedWithoutTheIsDeletedClause === 1;
  report.verdict = agree ? "CONFIRMED" : "NOT-CONFIRMED";
  report.conclusion = agree
    ? "The `isDeleted: false` clause is the whole cause. As declared, the unique index accepts a SECOND identical live UtilityBill (its partial filter matches no document, because UtilityBill has no isDeleted field and an ABSENT field does not equal false). With the clause removed and nothing else changed, the same second insert is refused with E11000. The duplicate-detection aggregation at bill-index.ts:143 carries the same clause, so it reports 0 duplicate groups over a collection that holds one - which is why no run has ever reported this."
    : "The three arms did not agree; read the figures before concluding anything.";
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(report.verdict + ": " + report.conclusion);
  process.exit(agree ? 0 : 1);
} catch (e) {
  report.verdict = "CANNOT-ANSWER"; report.reason = String(e.message);
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.error("CANNOT-ANSWER: " + e.message);
  process.exit(2);
} finally {
  await mc.close();
}
