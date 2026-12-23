/*
 * TICKET 81, F19 fixed: do the count and the backfill reach bills written before `isVoided` existed?
 *
 * Only the API common to before and after the fix is used (`countLiveBillDuplicates` and a full
 * `utilityBillIndexUp`), so the SAME script runs as the red control on the code before the fix.
 * Two plants, each through the DRIVER with no `isVoided` key (Prisma cannot write an absent required
 * field), each in a freshly dropped database:
 *
 *   P1  two legacy SENT bills for one unit and period.        The live count must say 1 group.
 *   P2  unit H: a legacy SENT and a legacy CANCELLED bill for one period (not a duplicate);
 *       unit K: one legacy SENT bill.                          A full up run must leave EVERY bill
 *       with an `isVoided` that equals `status === "CANCELLED"`, create the index, and the index must
 *       then refuse a second live bill for unit K (E11000).
 *
 * Also reported, not judged: what `isVoided: { $ne: true }` - the predicate first proposed for the live
 * count - says about P2. It counts unit H's legacy CANCELLED bill as live.
 *
 * Exit 0 if every check holds; 1 if any fails; 9 if it cannot answer. 127.0.0.1 only.
 *
 *   M81_MONGO_URL="mongodb://127.0.0.1:27481/?replicaSet=rs0&directConnection=true" \
 *     npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/m2/measure-legacy-bills-count-and-backfill.ts --label <text> --out <file.json>
 */
import { writeFileSync } from "node:fs";
import { MongoClient, ObjectId } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { countLiveBillDuplicates, UTILITY_BILL_COLLECTION } from "../../src/business/utility/bill-index";
import { utilityBillIndexUp } from "../utility-bill-index-up";

/** Either counter shape: an array of rows (before ticket 81's review fix) or `{ total, sample }` (after). */
const totalOf = (r: unknown): number => (Array.isArray(r) ? r.length : (r as { total: number }).total);

const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main(): Promise<number> {
  const URL = process.env.M81_MONGO_URL ?? "";
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL)) return 9;
  const DB = "t81_legacy_count_backfill_measure";
  const [base, query] = URL.split("/?");
  const mongo = new MongoClient(URL);
  await mongo.connect();
  const prisma = new PrismaClient({ datasources: { db: { url: `${base}/${DB}?${query ?? ""}` } } });
  const col = mongo.db(DB).collection(UTILITY_BILL_COLLECTION);
  const legacy = (unitId: ObjectId, status: string) => ({
    billNumber: `UB-${Math.random().toString(36).slice(2, 8)}`,
    issueDate: new Date("2026-10-31T00:00:00.000Z"),
    previousReading: 0, currentReading: 60, unitsUsed: 60, ratePerUnit: 2, unitLabel: "kWh",
    usageCost: 120, previousBalance: 0, totalAmount: 120, status, unitId,
    billingPeriodStart: new Date("2026-10-01T00:00:00.000Z"),
    billingPeriodEnd: new Date("2026-10-31T00:00:00.000Z"),
    utilityCompanyId: new ObjectId(), utilityCustomerId: new ObjectId(), parentCompanyId: new ObjectId(),
    createdAt: new Date(), updatedAt: new Date(),
  });
  try {
    // ---- P1
    await mongo.db(DB).dropDatabase();
    const g = new ObjectId();
    await col.insertMany([legacy(g, "SENT"), legacy(g, "SENT")]);
    const p1Groups = totalOf(await countLiveBillDuplicates(prisma));

    // ---- P2
    await mongo.db(DB).dropDatabase();
    const h = new ObjectId();
    const k = new ObjectId();
    await col.insertMany([legacy(h, "SENT"), legacy(h, "CANCELLED"), legacy(k, "SENT")]);
    const neTrue = (await col
      .aggregate([
        { $match: { unitId: { $type: "objectId" }, isVoided: { $ne: true } } },
        { $group: { _id: "$unitId", n: { $sum: 1 } } },
        { $match: { n: { $gt: 1 } } },
      ])
      .toArray()).length;
    const p2LiveGroups = totalOf(await countLiveBillDuplicates(prisma));
    const lines: string[] = [];
    const up = await utilityBillIndexUp(prisma as never, { log: (s) => lines.push(s) });
    const after = await col.find({}).toArray();
    const missingAfter = after.filter((d) => typeof d.isVoided !== "boolean").length;
    const agreeAfter = after.every((d) => d.isVoided === (d.status === "CANCELLED"));
    let secondLiveForK: string;
    try {
      await col.insertOne({ ...legacy(k, "SENT"), isVoided: false });
      secondLiveForK = "ACCEPTED";
    } catch (e) {
      secondLiveForK = /E11000|duplicate key/.test(String((e as Error).message)) ? "REFUSED E11000" : `ERROR ${String(e)}`;
    }

    const checks = {
      p1_liveCountSeesLegacyDuplicate: p1Groups === 1,
      p2_noFalseDuplicateFromLegacyCancelled: p2LiveGroups === 0,
      p2_noBillLeftWithoutIsVoided: missingAfter === 0,
      p2_isVoidedAgreesWithStatus: agreeAfter,
      p2_indexCreated: up.index === "CREATED",
      p2_secondLiveBillRefused: secondLiveForK === "REFUSED E11000",
    };
    const report = {
      label: arg("--label") ?? null,
      p1: { planted: "2 legacy SENT, one unit+period, no isVoided key", truthGroups: 1, liveCountGroups: p1Groups },
      p2: {
        planted: "unit H: legacy SENT + legacy CANCELLED; unit K: legacy SENT; no isVoided key",
        truthGroups: 0,
        liveCountGroups: p2LiveGroups,
        informational_isVoidedNeTrueGroups: neTrue,
        upResult: up,
        upLog: lines,
        billsWithoutBooleanIsVoidedAfterUp: missingAfter,
        isVoidedAgreesWithStatusAfterUp: agreeAfter,
        secondLiveBillForUnitK: secondLiveForK,
      },
      checks,
    };
    const out = arg("--out");
    if (out) writeFileSync(out, JSON.stringify(report, null, 1) + "\n");
    console.log(JSON.stringify(report));
    return Object.values(checks).every(Boolean) ? 0 : 1;
  } finally {
    await mongo.db(DB).dropDatabase();
    await prisma.$disconnect();
    await mongo.close();
  }
}

main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(9); });
