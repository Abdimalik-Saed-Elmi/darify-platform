import "dotenv/config";
import { MongoClient } from "mongodb";

/**
 * Renames hasOwnConfiguration → isOwnCompanyUtility with inverted semantics:
 * old true (external / own config) → new false
 * old false (internal / inherit) → new true
 */
async function run() {
  const uri = process.env.DATABASE_URL;
  if (!uri) throw new Error("DATABASE_URL is required");

  const client = new MongoClient(uri);
  await client.connect();
  try {
    const dbName = new URL(uri).pathname.replace("/", "") || undefined;
    const db = client.db(dbName);
    const col = db.collection("UtilityCompany");

    const rows = await col
      .find(
        { hasOwnConfiguration: { $exists: true } },
        { projection: { _id: 1, hasOwnConfiguration: 1 } },
      )
      .toArray();

    let updated = 0;
    for (const row of rows) {
      const oldVal = Boolean(row.hasOwnConfiguration);
      await col.updateOne(
        { _id: row._id },
        {
          $set: { isOwnCompanyUtility: !oldVal },
          $unset: { hasOwnConfiguration: "" },
        },
      );
      updated += 1;
    }

    console.log(`Backfilled isOwnCompanyUtility on ${updated} utility companies`);
  } finally {
    await client.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
