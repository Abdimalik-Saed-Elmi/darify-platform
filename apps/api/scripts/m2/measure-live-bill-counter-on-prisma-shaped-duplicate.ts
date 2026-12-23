/*
 * TICKET 81, the headline pair: does `countLiveBillDuplicates` see a duplicate live bill that was
 * written THE WAY PRISMA WRITES IT?
 *
 * Two bills for one unit and one billing period are created through `prisma.utilityBill.create` -
 * not through the driver, and with no hand-written field - so each document carries exactly what the
 * application would write: `isVoided: false` by default, and NO `isDeleted`, because `UtilityBill`
 * has no such field. Then the code's own `countLiveBillDuplicates` is asked how many unit-and-period
 * groups hold more than one live bill.
 *
 * The same script is run at two commits: before the fix (the counter still filters on the absent
 * `isDeleted`) and after it. Nothing here copies either pipeline; it imports whichever the commit has.
 *
 * Verdict is the exit code: the NUMBER OF DUPLICATE GROUPS the counter reports (0 or 1 here; the
 * truth on this plant is 1), or 9 if it cannot answer. Its own database on a 127.0.0.1 mongod, dropped
 * before and after; it refuses any other host.
 *
 *   M81_MONGO_URL="mongodb://127.0.0.1:27481/?replicaSet=rs0&directConnection=true" \
 *     npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/m2/measure-live-bill-counter-on-prisma-shaped-duplicate.ts --label new --out <file.json>
 */
import { writeFileSync } from "node:fs";
import { MongoClient, ObjectId } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { countLiveBillDuplicates, UTILITY_BILL_COLLECTION } from "../../src/business/utility/bill-index";

/** Either counter shape: an array of rows (before ticket 81's review fix) or `{ total, sample }` (after). */
const totalOf = (r: unknown): number => (Array.isArray(r) ? r.length : (r as { total: number }).total);

const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main(): Promise<number> {
  const URL = process.env.M81_MONGO_URL ?? "";
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL)) {
    console.error("refusing: M81_MONGO_URL must be a 127.0.0.1 mongod");
    return 9;
  }
  const DB = "t81_live_bill_counter_measure";
  const [base, query] = URL.split("/?");
  const mongo = new MongoClient(URL);
  await mongo.connect();
  await mongo.db(DB).dropDatabase();
  const prisma = new PrismaClient({ datasources: { db: { url: `${base}/${DB}?${query ?? ""}` } } });
  try {
    const unitId = new ObjectId().toHexString();
    const one = () =>
      prisma.utilityBill.create({
        data: {
          billNumber: `UB-${Math.random().toString(36).slice(2, 8)}`,
          previousReading: 0,
          currentReading: 60,
          unitsUsed: 60,
          ratePerUnit: 2,
          unitLabel: "kWh",
          usageCost: 120,
          totalAmount: 120,
          status: "SENT",
          unitId,
          billingPeriodStart: new Date("2026-10-01T00:00:00.000Z"),
          billingPeriodEnd: new Date("2026-10-31T00:00:00.000Z"),
          utilityCompanyId: new ObjectId().toHexString(),
          utilityCustomerId: new ObjectId().toHexString(),
          parentCompanyId: new ObjectId().toHexString(),
        },
      });
    await one();
    await one();

    // Read the planted documents back through the DRIVER, so the shape is what is stored, not what
    // Prisma's model says.
    const docs = await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).find({}).toArray();
    const counted = await countLiveBillDuplicates(prisma);
    const report = {
      label: arg("--label") ?? null,
      plantedThroughPrisma: docs.length,
      plantedDocsCarryIsDeletedKey: docs.some((d) => "isDeleted" in d),
      plantedDocsIsVoided: docs.map((d) => d.isVoided),
      trueDuplicateGroups: 1,
      duplicateGroupsReportedByCounter: totalOf(counted),
      groups: counted,
    };
    const out = arg("--out");
    if (out) writeFileSync(out, JSON.stringify(report, null, 1) + "\n");
    console.log(JSON.stringify(report));
    return Math.min(totalOf(counted), 8);
  } finally {
    await mongo.db(DB).dropDatabase();
    await prisma.$disconnect();
    await mongo.close();
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(9);
  },
);
