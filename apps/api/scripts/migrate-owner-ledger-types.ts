/**
 * Owner Ledger vocabulary migration (NOT run automatically).
 *
 * Renames legacy OwnerLedgerType values on MongoDB `OwnerLedgerTransaction` documents:
 *   DEPOSIT    -> OWNER_TOP_UP  (Owner Top-up: money an Owner puts in)
 *   WITHDRAWAL -> OWNER_PAYOUT  (Owner Payout: money the Company pays out to an Owner)
 * and the matching manual referenceType strings:
 *   MANUAL_DEPOSIT    -> OWNER_TOP_UP
 *   MANUAL_WITHDRAWAL -> OWNER_PAYOUT
 *
 * Safe to re-run. Credit/debit direction is unchanged, so running balances stay valid.
 * After it has run on every environment, the legacy DEPOSIT / WITHDRAWAL enum values
 * can be removed from prisma/schema.prisma.
 *
 * Usage (from server/):
 *   npx ts-node scripts/migrate-owner-ledger-types.ts            # apply
 *   npx ts-node scripts/migrate-owner-ledger-types.ts --dry-run  # count only
 */
import "dotenv/config";
import { MongoClient } from "mongodb";

const TYPE_RENAMES: Record<string, string> = {
  DEPOSIT: "OWNER_TOP_UP",
  WITHDRAWAL: "OWNER_PAYOUT",
};

const REFERENCE_TYPE_RENAMES: Record<string, string> = {
  MANUAL_DEPOSIT: "OWNER_TOP_UP",
  MANUAL_WITHDRAWAL: "OWNER_PAYOUT",
};

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const dryRun = process.argv.includes("--dry-run");

  const client = new MongoClient(url);
  await client.connect();
  try {
    const coll = client.db().collection("OwnerLedgerTransaction");

    for (const [from, to] of Object.entries(TYPE_RENAMES)) {
      if (dryRun) {
        console.log(`type ${from} -> ${to}: ${await coll.countDocuments({ type: from })} rows`);
        continue;
      }
      const r = await coll.updateMany({ type: from }, { $set: { type: to } });
      console.log(`type ${from} -> ${to}: matched ${r.matchedCount}, modified ${r.modifiedCount}`);
    }

    for (const [from, to] of Object.entries(REFERENCE_TYPE_RENAMES)) {
      if (dryRun) {
        console.log(
          `referenceType ${from} -> ${to}: ${await coll.countDocuments({ referenceType: from })} rows`,
        );
        continue;
      }
      const r = await coll.updateMany(
        { referenceType: from },
        { $set: { referenceType: to } },
      );
      console.log(
        `referenceType ${from} -> ${to}: matched ${r.matchedCount}, modified ${r.modifiedCount}`,
      );
    }
  } finally {
    await client.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
