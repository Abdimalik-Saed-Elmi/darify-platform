/*
 * TICKET 81 / F19: is `utility-bill-index-up.ts --count-only` a PURE READ?
 *
 * The owner will be told to count production with it. If it writes, measuring production mutates it.
 *
 * A collection is planted through the DRIVER with every shape that tempts a backfill: a Prisma-shaped
 * live bill, a CANCELLED bill whose `isVoided` is still false (the field postdates the row), a SENT
 * bill marked voided (drift), and two legacy bills with NO `isVoided` key. The collection is hashed
 * (sha256 over every document in `_id` order, canonical extended JSON), `utilityBillIndexUp` is run
 * with `countOnly: true`, and the collection is hashed again.
 *
 * Exit 0 if the two hashes are byte-identical; exit 1 if the collection CHANGED; 9 if it cannot
 * answer. Its own database on a 127.0.0.1 mongod, dropped before and after.
 *
 *   M81_MONGO_URL="mongodb://127.0.0.1:27481/?replicaSet=rs0&directConnection=true" \
 *     npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/m2/measure-count-only-is-read-only.ts --label <text> --out <file.json>
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { BSON, MongoClient, ObjectId } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { UTILITY_BILL_COLLECTION } from "../../src/business/utility/bill-index";
import { utilityBillIndexUp } from "../utility-bill-index-up";

const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main(): Promise<number> {
  const URL = process.env.M81_MONGO_URL ?? "";
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL)) return 9;
  const DB = "t81_count_only_read_only_measure";
  const [base, query] = URL.split("/?");
  const mongo = new MongoClient(URL);
  await mongo.connect();
  await mongo.db(DB).dropDatabase();
  const prisma = new PrismaClient({ datasources: { db: { url: `${base}/${DB}?${query ?? ""}` } } });
  try {
    const col = mongo.db(DB).collection(UTILITY_BILL_COLLECTION);
    const bill = (over: Record<string, unknown>) => ({
      billNumber: `UB-${Math.random().toString(36).slice(2, 8)}`,
      issueDate: new Date("2026-10-31T00:00:00.000Z"),
      previousReading: 0, currentReading: 60, unitsUsed: 60, ratePerUnit: 2, unitLabel: "kWh",
      usageCost: 120, previousBalance: 0, totalAmount: 120, status: "SENT",
      unitId: new ObjectId(),
      billingPeriodStart: new Date("2026-10-01T00:00:00.000Z"),
      billingPeriodEnd: new Date("2026-10-31T00:00:00.000Z"),
      utilityCompanyId: new ObjectId(), utilityCustomerId: new ObjectId(), parentCompanyId: new ObjectId(),
      createdAt: new Date("2026-10-31T00:00:00.000Z"), updatedAt: new Date("2026-10-31T00:00:00.000Z"),
      ...over,
    });
    const legacy = (status: string) => {
      const b: Record<string, unknown> = bill({ status });
      return b; // no isVoided key at all
    };
    await col.insertMany([
      bill({ isVoided: false }),
      bill({ status: "CANCELLED", isVoided: false }),
      bill({ status: "SENT", isVoided: true }),
      legacy("SENT"),
      legacy("CANCELLED"),
    ]);

    const hash = async () => {
      const docs = await col.find({}).sort({ _id: 1 }).toArray();
      return createHash("sha256").update(BSON.EJSON.stringify(docs, { relaxed: false })).digest("hex");
    };
    const before = await hash();
    const lines: string[] = [];
    const result = await utilityBillIndexUp(prisma as never, { countOnly: true, log: (s) => lines.push(s) });
    const after = await hash();
    const report = {
      label: arg("--label") ?? null,
      plantedDocuments: 5,
      sha256Before: before,
      sha256After: after,
      identical: before === after,
      countOnlyResult: result,
      countOnlyLog: lines,
    };
    const out = arg("--out");
    if (out) writeFileSync(out, JSON.stringify(report, null, 1) + "\n");
    console.log(JSON.stringify(report));
    return before === after ? 0 : 1;
  } finally {
    await mongo.db(DB).dropDatabase();
    await prisma.$disconnect();
    await mongo.close();
  }
}

main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(9); });
