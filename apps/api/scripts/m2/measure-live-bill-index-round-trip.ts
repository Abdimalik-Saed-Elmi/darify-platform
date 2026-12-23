/*
 * TICKET 81: is there a way BACK? `utility-bill-index-down.ts`, round-tripped from both possible starts.
 *
 *   START none      (the up script never ran):          up, then `down --to none`
 *   START previous  (production holds the pre-81 index): `down --to none`, up, then `down --to previous`
 *
 * Each start snapshots the collection's index set through the DRIVER (`listIndexes`: Prisma cannot
 * deserialise a `$type` partial filter), runs the sequence, and snapshots again. Each must be
 * IDENTICAL. And a PLANTED wrong way back - START previous, but the last step `--to none` - must be
 * reported DIFFERENT, or the comparison is not looking.
 *
 * Exit 0 if both round trips are identical AND the plant differs; 1 otherwise; 9 cannot answer.
 * Its own database on a 127.0.0.1 mongod, dropped before and after.
 *
 *   M81_MONGO_URL="mongodb://127.0.0.1:27481/?replicaSet=rs0&directConnection=true" \
 *     npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/m2/measure-live-bill-index-round-trip.ts --out <file.json>
 */
import { writeFileSync } from "node:fs";
import { MongoClient, ObjectId } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { UTILITY_BILL_COLLECTION } from "../../src/business/utility/bill-index";
import { utilityBillIndexUp } from "../utility-bill-index-up";
import { PREVIOUS_ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX, utilityBillIndexDown } from "../utility-bill-index-down";

async function main(): Promise<number> {
  const URL = process.env.M81_MONGO_URL ?? "";
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL)) return 9;
  const DB = "t81_index_round_trip_measure";
  const [base, query] = URL.split("/?");
  const mongo = new MongoClient(URL);
  await mongo.connect();
  const prisma = new PrismaClient({ datasources: { db: { url: `${base}/${DB}?${query ?? ""}` } } });
  const col = mongo.db(DB).collection(UTILITY_BILL_COLLECTION);
  const quiet = { log: () => undefined };
  const snapshot = async () =>
    JSON.stringify((await col.indexes()).sort((a, b) => String(a.name).localeCompare(String(b.name))));

  const fresh = async (withPrevious: boolean) => {
    await mongo.db(DB).dropDatabase();
    await col.insertOne({
      billNumber: "UB-RT", status: "SENT", isVoided: false, unitId: new ObjectId(),
      billingPeriodStart: new Date("2026-10-01T00:00:00.000Z"), billingPeriodEnd: new Date("2026-10-31T00:00:00.000Z"),
    });
    if (withPrevious) {
      await mongo.db(DB).command({ createIndexes: UTILITY_BILL_COLLECTION, indexes: [{ ...PREVIOUS_ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX }] });
    }
  };

  try {
    const steps: Record<string, unknown[]> = { none: [], previous: [], planted: [] };

    await fresh(false);
    const noneBefore = await snapshot();
    steps.none.push(await utilityBillIndexUp(prisma as never, quiet));
    const noneMiddle = await snapshot();
    steps.none.push(await utilityBillIndexDown(prisma, "none", quiet));
    const noneAfter = await snapshot();

    await fresh(true);
    const prevBefore = await snapshot();
    steps.previous.push(await utilityBillIndexUp(prisma as never, quiet)); // must be CONFLICT
    steps.previous.push(await utilityBillIndexDown(prisma, "none", quiet));
    steps.previous.push(await utilityBillIndexUp(prisma as never, quiet));
    const prevMiddle = await snapshot();
    steps.previous.push(await utilityBillIndexDown(prisma, "previous", quiet));
    const prevAfter = await snapshot();

    await fresh(true);
    const plantBefore = await snapshot();
    steps.planted.push(await utilityBillIndexDown(prisma, "none", quiet));
    steps.planted.push(await utilityBillIndexUp(prisma as never, quiet));
    steps.planted.push(await utilityBillIndexDown(prisma, "none", quiet)); // the WRONG way back
    const plantAfter = await snapshot();

    const checks = {
      startNone_upChangedTheIndexSet: noneMiddle !== noneBefore,
      startNone_roundTripIdentical: noneAfter === noneBefore,
      startPrevious_upRefusesWithConflictFirst: (steps.previous[0] as { index: string }).index === "CONFLICT",
      startPrevious_upChangedTheIndexSet: prevMiddle !== prevBefore,
      startPrevious_roundTripIdentical: prevAfter === prevBefore,
      planted_wrongWayBackIsReportedDifferent: plantAfter !== plantBefore,
    };
    const report = {
      checks,
      startNone: { before: JSON.parse(noneBefore), afterUp: JSON.parse(noneMiddle), after: JSON.parse(noneAfter), steps: steps.none },
      startPrevious: { before: JSON.parse(prevBefore), afterUp: JSON.parse(prevMiddle), after: JSON.parse(prevAfter), steps: steps.previous },
      planted: { before: JSON.parse(plantBefore), after: JSON.parse(plantAfter), steps: steps.planted },
    };
    const i = process.argv.indexOf("--out");
    if (i > 0) writeFileSync(process.argv[i + 1], JSON.stringify(report, null, 1) + "\n");
    console.log(JSON.stringify(checks));
    return Object.values(checks).every(Boolean) ? 0 : 1;
  } finally {
    await mongo.db(DB).dropDatabase();
    await prisma.$disconnect();
    await mongo.close();
  }
}

main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(9); });
