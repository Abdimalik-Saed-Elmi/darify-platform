/**
 * Run BEFORE deploying code that expects new BusinessType enum values.
 * Maps legacy retail `businessType` strings on MongoDB `Company` documents.
 *
 * Usage (from server-skyproperty):
 *   npm run db:migrate:business-type
 *   npx ts-node scripts/migrate-business-type-to-pm.ts
 */
import "dotenv/config";
import { MongoClient } from "mongodb";

const LEGACY_TO_PM: Record<string, string> = {
  SUPERMARKET: "PROPERTY_MANAGEMENT",
  CLOTHING: "REAL_ESTATE",
  WAREHOUSE: "PROPERTY_MANAGEMENT",
  RESTAURANT: "DEVELOPER",
};

/** Values allowed by Prisma enum `BusinessType` after the PM refactor. */
const VALID_PM_BUSINESS_TYPES = [
  "REAL_ESTATE",
  "PROPERTY_MANAGEMENT",
  "DEVELOPER",
] as const;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is required");
  }

  const client = new MongoClient(url);
  await client.connect();

  try {
    const db = client.db();
    const coll = db.collection("Company");

    for (const [from, to] of Object.entries(LEGACY_TO_PM)) {
      const r = await coll.updateMany(
        { businessType: from },
        { $set: { businessType: to } },
      );
      console.log(
        `${from} -> ${to}: matched ${r.matchedCount}, modified ${r.modifiedCount}`,
      );
    }

    const catchAllFilter = {
      $nor: VALID_PM_BUSINESS_TYPES.map((t) => ({ businessType: t })),
    };
    const catchAll = await coll.updateMany(catchAllFilter, {
      $set: { businessType: "PROPERTY_MANAGEMENT" },
    });
    console.log(
      `catch-all (not in ${VALID_PM_BUSINESS_TYPES.join(", ")}): matched ${catchAll.matchedCount}, modified ${catchAll.modifiedCount}`,
    );
  } finally {
    await client.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
