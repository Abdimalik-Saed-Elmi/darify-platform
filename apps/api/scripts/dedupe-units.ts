/**
 * Disambiguate duplicate (buildingId, unitNumber) rows in MongoDB `Unit` so
 * Prisma can create @@unique([buildingId, unitNumber]).
 *
 * Keeps one document per duplicate group (prefer not deleted, then oldest createdAt, then smallest _id).
 * Renames others: <unitNumber>-DUP-<last6OfObjectId>
 *
 * Usage (from server-skyproperty):
 *   npm run db:dedupe-units:dry-run   (preview; reliable on Windows)
 *   npm run db:dedupe-units           (apply renames)
 *   DRY_RUN=1 npm run db:dedupe-units
 *   npx prisma db push
 */
import "dotenv/config";
import * as fs from "fs";
import * as path from "path";
import { MongoClient, type ObjectId } from "mongodb";

/** npm on Windows may not forward `--` args; also support `DRY_RUN=1` or `npm run db:dedupe-units:dry-run`. */
const dryRun =
  process.argv.includes("--dry-run") ||
  process.env.DRY_RUN === "1" ||
  process.env.DRY_RUN === "true";

type UnitDocRef = {
  _id: ObjectId;
  isDeleted?: boolean;
  createdAt?: Date;
};

type DupGroup = {
  _id: { buildingId: ObjectId; unitNumber: string };
  count: number;
  docs: UnitDocRef[];
};

function compareForKeeper(a: UnitDocRef, b: UnitDocRef): number {
  const delA = a.isDeleted === true ? 1 : 0;
  const delB = b.isDeleted === true ? 1 : 0;
  if (delA !== delB) return delA - delB;

  const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (tA !== tB) return tA - tB;

  return String(a._id).localeCompare(String(b._id));
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is required");
  }

  const client = new MongoClient(url);
  await client.connect();

  try {
    const col = client.db().collection("Unit");

    const groups = (await col
      .aggregate([
        {
          $group: {
            _id: { buildingId: "$buildingId", unitNumber: "$unitNumber" },
            count: { $sum: 1 },
            docs: {
              $push: {
                _id: "$_id",
                isDeleted: "$isDeleted",
                createdAt: "$createdAt",
              },
            },
          },
        },
        { $match: { count: { $gt: 1 } } },
      ])
      .toArray()) as unknown as DupGroup[];

    if (groups.length === 0) {
      console.log("No duplicate (buildingId, unitNumber) groups found.");
      return;
    }

    const log: Array<{
      _id: string;
      buildingId: string;
      original: string;
      renamed: string;
    }> = [];

    let renamed = 0;
    for (const g of groups) {
      const sorted = g.docs.slice().sort(compareForKeeper);
      const [, ...rest] = sorted;

      for (const d of rest) {
        const suffix = d._id.toHexString().slice(-6);
        const newValue = `${g._id.unitNumber}-DUP-${suffix}`;
        log.push({
          _id: d._id.toHexString(),
          buildingId: g._id.buildingId.toHexString(),
          original: g._id.unitNumber,
          renamed: newValue,
        });
        if (!dryRun) {
          await col.updateOne(
            { _id: d._id },
            { $set: { unitNumber: newValue, updatedAt: new Date() } },
          );
        }
        renamed++;
      }
    }

    console.log(
      dryRun
        ? `[dry-run] Would rename ${renamed} Unit document(s) across ${groups.length} duplicate group(s).`
        : `Renamed ${renamed} Unit document(s) across ${groups.length} duplicate group(s).`,
    );
    console.table(log);

    const logPath = path.join(__dirname, "dedupe-units.log.json");
    fs.writeFileSync(
      logPath,
      JSON.stringify(
        {
          dryRun,
          at: new Date().toISOString(),
          groups: groups.length,
          renames: renamed,
          entries: log,
        },
        null,
        2,
      ),
      "utf8",
    );
    console.log(`Wrote ${logPath}`);
  } finally {
    await client.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
