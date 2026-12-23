/**
 * ONE LIVE BILL PER UNIT AND PERIOD, DOWN - the way back from `utility-bill-index-up.ts`. Not run
 * automatically, and it never touches a bill: it changes the INDEX only.
 *
 * Ticket 81. The index used to be defined with `isDeleted: false` in its partial filter, and
 * `UtilityBill` has no `isDeleted` field, so that index matched no document and guarded nothing. The
 * corrected up script cannot replace it in place: an index of the same NAME with a different
 * definition is refused with 86 IndexKeySpecsConflict. So the old one has to be dropped on purpose,
 * and a production index change needs a way back. This is both.
 *
 * `--to` is REQUIRED, because "before" is one of two states and only the operator knows which:
 *
 *   --to none      drop `one_live_bill_per_unit_period`, whatever its definition, and leave nothing.
 *                  The state of a database the up script never ran on - and the step to take BEFORE
 *                  the corrected up script on a database that holds the pre-ticket-81 index.
 *
 *   --to previous  drop it, then recreate the PRE-TICKET-81 definition exactly as it was
 *                  (`PREVIOUS_ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX` below). That index guards nothing;
 *                  it is restored only because a rollback must restore what was there.
 *
 * The round trip is proven by `scripts/m2/measure-live-bill-index-round-trip.ts`: from either start,
 * down/up/down leaves the collection's index set identical to before.
 *
 *   npx ts-node -P scripts/tsconfig.scripts.json scripts/utility-bill-index-down.ts --to none
 *   npx ts-node -P scripts/tsconfig.scripts.json scripts/utility-bill-index-down.ts --to previous
 *
 * Exit codes: 0 done, 2 `--to` missing or not one of the two, 1 an error.
 */
import { PrismaClient } from "@prisma/client";
import {
  dropOneLiveBillPerUnitPeriodIndex,
  ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX,
  UTILITY_BILL_COLLECTION,
} from "../src/business/utility/bill-index";

/**
 * The definition on main before ticket 81, kept verbatim - field order included, because MongoDB
 * compares and reports a partial filter as written. DO NOT import this anywhere else: it is a rollback
 * target, not a guard. It lives under `scripts/`, outside the partial-filter gate's walk of `src/`, on
 * purpose - the gate is right that `isDeleted` is not a field of `UtilityBill`.
 */
export const PREVIOUS_ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX = {
  name: ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name,
  key: { unitId: 1, billingPeriodStart: 1, billingPeriodEnd: 1 },
  unique: true,
  partialFilterExpression: {
    unitId: { $type: "objectId" },
    billingPeriodStart: { $type: "date" },
    billingPeriodEnd: { $type: "date" },
    isDeleted: false,
    isVoided: false,
  },
} as const;

type RawDb = Pick<PrismaClient, "$runCommandRaw">;

export async function utilityBillIndexDown(
  db: RawDb,
  to: "none" | "previous",
  opts: { log?: (s: string) => void } = {},
): Promise<{ dropped: "DROPPED" | "ABSENT"; restored: "PREVIOUS" | null }> {
  const log = opts.log ?? ((s: string) => console.log(s));
  const dropped = await dropOneLiveBillPerUnitPeriodIndex(db);
  log(`${ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name} on ${UTILITY_BILL_COLLECTION}: ${dropped}.`);
  if (to === "none") return { dropped, restored: null };
  await db.$runCommandRaw({
    createIndexes: UTILITY_BILL_COLLECTION,
    indexes: [{ ...PREVIOUS_ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX }],
  });
  log("the pre-ticket-81 definition is restored (it filters on the absent isDeleted, and guards nothing).");
  return { dropped, restored: "PREVIOUS" };
}

if (require.main === module) {
  const i = process.argv.indexOf("--to");
  const to = i > 0 ? process.argv[i + 1] : undefined;
  if (to !== "none" && to !== "previous") {
    console.error("usage: utility-bill-index-down.ts --to none|previous   (required: which state is 'before'?)");
    process.exit(2);
  }
  const prisma = new PrismaClient();
  utilityBillIndexDown(prisma, to)
    .then(() => {
      process.exitCode = 0;
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
