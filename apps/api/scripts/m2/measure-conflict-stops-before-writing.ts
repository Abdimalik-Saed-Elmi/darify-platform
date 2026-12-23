/*
 * TICKET 81, review blocker 2: when the PRE-81 index is in place, does the up script stop BEFORE it
 * writes a bill?
 *
 * Production almost certainly holds the pre-81 index. The corrected up script cannot replace it (86
 * IndexKeySpecsConflict). If it backfills first and only then meets the conflict, its first real run
 * modifies bills and stops - and the down script restores the index, not the bills.
 *
 * Plant: the pre-81 index (exactly as `utility-bill-index-down.ts --to previous` restores it), one
 * legacy SENT bill with no `isVoided`, and one CANCELLED bill with `isVoided: false` - both of which the
 * backfill would rewrite. Hash the collection (sha256, canonical EJSON, `_id` order), run the FULL up
 * script, hash again.
 *
 * Exit 0 if it returned CONFLICT and the hashes are byte-identical; 1 otherwise; 9 cannot answer.
 *
 *   M81_MONGO_URL="mongodb://127.0.0.1:27481/?replicaSet=rs0&directConnection=true" \
 *     npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/m2/measure-conflict-stops-before-writing.ts --label <text> --out <file.json>
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { BSON, MongoClient, ObjectId } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { UTILITY_BILL_COLLECTION } from "../../src/business/utility/bill-index";
import { utilityBillIndexUp } from "../utility-bill-index-up";
import { PREVIOUS_ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX } from "../utility-bill-index-down";

const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main(): Promise<number> {
  const URL = process.env.M81_MONGO_URL ?? "";
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL)) return 9;
  const DB = "t81_conflict_before_write_measure";
  const [base, query] = URL.split("/?");
  const mongo = new MongoClient(URL);
  await mongo.connect();
  await mongo.db(DB).dropDatabase();
  const prisma = new PrismaClient({ datasources: { db: { url: `${base}/${DB}?${query ?? ""}` } } });
  try {
    const col = mongo.db(DB).collection(UTILITY_BILL_COLLECTION);
    const bill = (over: Record<string, unknown>) => ({
      billNumber: `UB-${Math.random().toString(36).slice(2, 8)}`, issueDate: new Date("2026-10-31T00:00:00.000Z"),
      previousReading: 0, currentReading: 60, unitsUsed: 60, ratePerUnit: 2, unitLabel: "kWh",
      usageCost: 120, previousBalance: 0, totalAmount: 120, status: "SENT", unitId: new ObjectId(),
      billingPeriodStart: new Date("2026-10-01T00:00:00.000Z"), billingPeriodEnd: new Date("2026-10-31T00:00:00.000Z"),
      utilityCompanyId: new ObjectId(), utilityCustomerId: new ObjectId(), parentCompanyId: new ObjectId(),
      createdAt: new Date("2026-10-31T00:00:00.000Z"), updatedAt: new Date("2026-10-31T00:00:00.000Z"),
      ...over,
    });
    await col.insertMany([bill({}), bill({ status: "CANCELLED", isVoided: false })]); // the first has NO isVoided
    await mongo.db(DB).command({ createIndexes: UTILITY_BILL_COLLECTION, indexes: [{ ...PREVIOUS_ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX }] });

    const hash = async () =>
      createHash("sha256").update(BSON.EJSON.stringify(await col.find({}).sort({ _id: 1 }).toArray(), { relaxed: false })).digest("hex");
    const before = await hash();
    const lines: string[] = [];
    const up = await utilityBillIndexUp(prisma as never, { log: (s) => lines.push(s) });
    const after = await hash();
    const report = {
      label: arg("--label") ?? null,
      sha256Before: before,
      sha256After: after,
      identical: before === after,
      upResult: up,
      upLog: lines,
    };
    const out = arg("--out");
    if (out) writeFileSync(out, JSON.stringify(report, null, 1) + "\n");
    console.log(JSON.stringify(report));
    return up.index === "CONFLICT" && before === after ? 0 : 1;
  } finally {
    await mongo.db(DB).dropDatabase();
    await prisma.$disconnect();
    await mongo.close();
  }
}

main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(9); });
