/*
 * TICKET 81, the brief's premise about `isVoided`, measured rather than assumed: "the up script
 * backfills it on legacy documents".
 *
 * A LEGACY bill is one written before `isVoided` existed, so the field is ABSENT - not false. Two such
 * live bills (status SENT) for one unit and period are planted through the DRIVER (Prisma cannot write
 * an absent required field), plus one legacy CANCELLED bill. Then `utilityBillIndexUp` is run with
 * --count-only semantics, and the stored documents are read back.
 *
 * Exit 0 if the up script leaves every planted document carrying a boolean `isVoided` AND the counter
 * finds the legacy duplicate; exit 1 if either fails (the premise is false); 9 if it cannot answer.
 * Its own database on a 127.0.0.1 mongod, dropped before and after.
 *
 *   M81_MONGO_URL="mongodb://127.0.0.1:27481/?replicaSet=rs0&directConnection=true" \
 *     npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/m2/measure-legacy-bills-without-isvoided.ts --out <file.json>
 */
import { writeFileSync } from "node:fs";
import { MongoClient, ObjectId } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { countLiveBillDuplicates, UTILITY_BILL_COLLECTION } from "../../src/business/utility/bill-index";
import { utilityBillIndexUp } from "../utility-bill-index-up";

/** Either counter shape: an array of rows (before ticket 81's review fix) or `{ total, sample }` (after). */
const totalOf = (r: unknown): number => (Array.isArray(r) ? r.length : (r as { total: number }).total);

async function main(): Promise<number> {
  const URL = process.env.M81_MONGO_URL ?? "";
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL)) return 9;
  const DB = "t81_legacy_isvoided_measure";
  const [base, query] = URL.split("/?");
  const mongo = new MongoClient(URL);
  await mongo.connect();
  await mongo.db(DB).dropDatabase();
  const prisma = new PrismaClient({ datasources: { db: { url: `${base}/${DB}?${query ?? ""}` } } });
  try {
    const col = mongo.db(DB).collection(UTILITY_BILL_COLLECTION);
    const unitId = new ObjectId();
    const legacy = (status: string) => ({
      billNumber: `UB-${Math.random().toString(36).slice(2, 8)}`,
      issueDate: new Date("2026-10-31T00:00:00.000Z"),
      previousReading: 0, currentReading: 60, unitsUsed: 60, ratePerUnit: 2, unitLabel: "kWh",
      usageCost: 120, previousBalance: 0, totalAmount: 120, status,
      unitId,
      billingPeriodStart: new Date("2026-10-01T00:00:00.000Z"),
      billingPeriodEnd: new Date("2026-10-31T00:00:00.000Z"),
      utilityCompanyId: new ObjectId(), utilityCustomerId: new ObjectId(), parentCompanyId: new ObjectId(),
      createdAt: new Date(), updatedAt: new Date(),
      // NO isVoided: written before the field existed.
    });
    await col.insertMany([legacy("SENT"), legacy("SENT"), { ...legacy("CANCELLED"), unitId: new ObjectId() }]);

    const countBeforeUp = totalOf(await countLiveBillDuplicates(prisma));
    const lines: string[] = [];
    const up = await utilityBillIndexUp(prisma as never, { countOnly: true, log: (s) => lines.push(s) });
    const after = await col.find({}).toArray();
    const report = {
      planted: { legacyLiveSameUnitPeriod: 2, legacyCancelled: 1, isVoidedKeyPresentOnAny: false },
      duplicateGroupsBeforeUpScript: countBeforeUp,
      upScript: up,
      upScriptLog: lines,
      afterUpScript: after.map((d) => ({ status: d.status, hasIsVoidedKey: "isVoided" in d, isVoided: d.isVoided ?? null })),
      truth: { duplicateGroups: 1 },
    };
    const i = process.argv.indexOf("--out");
    if (i > 0) writeFileSync(process.argv[i + 1], JSON.stringify(report, null, 1) + "\n");
    console.log(JSON.stringify(report));
    const allBackfilled = after.every((d) => typeof d.isVoided === "boolean");
    return allBackfilled && up.duplicates === 1 ? 0 : 1;
  } finally {
    await mongo.db(DB).dropDatabase();
    await prisma.$disconnect();
    await mongo.close();
  }
}

main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(9); });
