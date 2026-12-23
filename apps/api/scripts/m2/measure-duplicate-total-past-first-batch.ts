/*
 * TICKET 81, review blocker 1: is the duplicate count the owner rules on TRUNCATED?
 *
 * An `aggregate` reply's first batch holds at most 101 documents. A counter that reads only
 * `cursor.firstBatch` reports at most 101 groups however many there are. This plants 150 real
 * duplicate groups (300 Prisma-shaped bills, two per unit and period) and asks both the counter and
 * `utilityBillIndexUp({ countOnly: true })` for the number.
 *
 * Works against either counter shape (an array before the fix, `{ total, sample }` after), so the same
 * script is the red control. Exit 0 if both report 150; 1 otherwise; 9 if it cannot answer.
 * Its own database on a 127.0.0.1 mongod, dropped before and after.
 *
 *   M81_MONGO_URL="mongodb://127.0.0.1:27481/?replicaSet=rs0&directConnection=true" \
 *     npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/m2/measure-duplicate-total-past-first-batch.ts --label <text> --out <file.json>
 */
import { writeFileSync } from "node:fs";
import { MongoClient, ObjectId } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { countLiveBillDuplicates, UTILITY_BILL_COLLECTION } from "../../src/business/utility/bill-index";
import { utilityBillIndexUp } from "../utility-bill-index-up";

const GROUPS = 150;
const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main(): Promise<number> {
  const URL = process.env.M81_MONGO_URL ?? "";
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL)) return 9;
  const DB = "t81_duplicate_total_measure";
  const [base, query] = URL.split("/?");
  const mongo = new MongoClient(URL);
  await mongo.connect();
  await mongo.db(DB).dropDatabase();
  const prisma = new PrismaClient({ datasources: { db: { url: `${base}/${DB}?${query ?? ""}` } } });
  try {
    const docs: Record<string, unknown>[] = [];
    for (let g = 0; g < GROUPS; g++) {
      const unitId = new ObjectId();
      for (let c = 0; c < 2; c++) {
        docs.push({
          billNumber: `UB-${g}-${c}`, issueDate: new Date("2026-10-31T00:00:00.000Z"),
          previousReading: 0, currentReading: 60, unitsUsed: 60, ratePerUnit: 2, unitLabel: "kWh",
          usageCost: 120, previousBalance: 0, totalAmount: 120, status: "SENT", isVoided: false, unitId,
          billingPeriodStart: new Date("2026-10-01T00:00:00.000Z"), billingPeriodEnd: new Date("2026-10-31T00:00:00.000Z"),
          utilityCompanyId: new ObjectId(), utilityCustomerId: new ObjectId(), parentCompanyId: new ObjectId(),
          createdAt: new Date(), updatedAt: new Date(),
        });
      }
    }
    await mongo.db(DB).collection(UTILITY_BILL_COLLECTION).insertMany(docs);

    const r = (await countLiveBillDuplicates(prisma)) as unknown;
    const counterTotal = Array.isArray(r) ? r.length : (r as { total: number }).total;
    const lines: string[] = [];
    const up = await utilityBillIndexUp(prisma as never, { countOnly: true, log: (s) => lines.push(s) });
    const report = {
      label: arg("--label") ?? null,
      plantedDuplicateGroups: GROUPS,
      counterShape: Array.isArray(r) ? "array (rows from cursor.firstBatch)" : "{ total, sample }",
      counterTotal,
      upScriptDuplicates: up.duplicates,
      upScriptRefusalLines: lines.filter((l) => /REFUSED|more/.test(l)),
    };
    const out = arg("--out");
    if (out) writeFileSync(out, JSON.stringify(report, null, 1) + "\n");
    console.log(JSON.stringify(report));
    return counterTotal === GROUPS && up.duplicates === GROUPS ? 0 : 1;
  } finally {
    await mongo.db(DB).dropDatabase();
    await prisma.$disconnect();
    await mongo.close();
  }
}

main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(9); });
