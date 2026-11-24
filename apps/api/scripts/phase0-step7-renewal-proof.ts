/**
 * Phase 0 step 7, LEASE_RENEWED proof (round 4 Q4-12). Run on a golden-master database AFTER a run
 * has written its outputs (the run's outputs are already on disk, so this changes no gate). Harness
 * mongod only.
 *
 * It drives the real pm writer path that LeaseController's update takes after it saves a Lease
 * (prisma.lease.update, then syncUnitOccupancy), on two live Leases:
 *   1. a renewal: the contract end moves 12 months later         -> must append LEASE_RENEWED;
 *   2. a shortening: another lease's contract end moves 1 day earlier -> must append CORRECTION.
 * Then it runs the step 7 rebuild check: the rebuilt view must equal the rows on every Unit, and
 * LEASE_RENEWED must be needed (rebuilding without it breaks the renewed Unit), as every other type is.
 *
 * Usage: npx ts-node -r tsconfig-paths/register --transpile-only scripts/phase0-step7-renewal-proof.ts
 *   (GM_MONGO_PORT selects the harness mongod; GM_DB_NAME the database, default sukaan_golden_master)
 */
import { PrismaClient } from "@prisma/client";
import { assertHarnessUrl, harnessDatabaseUrl } from "./golden-master/local-mongo";

async function main() {
  const url = harnessDatabaseUrl();
  assertHarnessUrl(url);
  process.env.DATABASE_URL = url; // the app's default client, if anything touches it, is the harness too
  const { sharedPrismaClientOptions } = await import("../src/lib/prisma-client-options");
  const { syncUnitOccupancy } = await import("../src/services/unit-occupancy.service");
  const { checkUnitHistory } = await import("./phase0-step7-unit-history-up");
  const db = new PrismaClient({ ...sharedPrismaClientOptions, datasources: { db: { url } } });
  try {
    const leases = await db.lease.findMany({
      // terminatedAt is absent, not null, on most rows: match both (Prisma on MongoDB treats them apart).
      where: { isDeleted: false, OR: [{ terminatedAt: null }, { terminatedAt: { isSet: false } }], endDate: { not: null } },
      select: { id: true, unitId: true, endDate: true },
      orderBy: { id: "asc" },
      take: 2,
    });
    if (leases.length < 2) throw new Error("need two running leases with a contract end");
    const [renew, shorten] = leases;
    const later = new Date(renew.endDate!);
    later.setUTCFullYear(later.getUTCFullYear() + 1);
    const earlier = new Date(shorten.endDate!.getTime() - 24 * 3600 * 1000);
    const before = await db.unitEvent.count();

    await db.lease.update({ where: { id: renew.id }, data: { endDate: later } });
    await syncUnitOccupancy(renew.unitId, db as never);
    await db.lease.update({ where: { id: shorten.id }, data: { endDate: earlier } });
    await syncUnitOccupancy(shorten.unitId, db as never);

    const appended = await db.unitEvent.findMany({ where: {}, orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip: before, select: { type: true, sourceRef: true } });
    console.log(`appended: ${JSON.stringify(appended)}`);
    const check = await checkUnitHistory(db as never);
    console.log(`Units: ${check.units}; rebuilt view = rows view on ${check.units - check.mismatchedUnits.length}`);
    console.log(`type needed by (Units that break without it): ${JSON.stringify(check.needed)}`);
    const problems: string[] = [];
    if (!appended.some((e) => e.type === "LEASE_RENEWED" && e.sourceRef === renew.id)) problems.push("the renewal did not append LEASE_RENEWED");
    if (appended.some((e) => e.type === "CORRECTION" && e.sourceRef === renew.id)) problems.push("the renewal appended a CORRECTION");
    if (!appended.some((e) => e.type === "CORRECTION" && e.sourceRef === shorten.id)) problems.push("the shortening did not append CORRECTION");
    if (check.mismatchedUnits.length) problems.push(`rebuilt view differs on ${check.mismatchedUnits.join(", ")}`);
    if (!(check.needed.LEASE_RENEWED?.neededBy >= 1)) problems.push("LEASE_RENEWED is not needed by any Unit");
    if (check.unneededTypes.length) problems.push(`types written but not needed: ${check.unneededTypes.join(", ")}`);
    if (problems.length) {
      console.log(`PROOF FAILED: ${problems.join("; ")}`);
      process.exitCode = 1;
    } else console.log("LEASE_RENEWED is written by the real writer path for a renewal, a shortening stays a CORRECTION, and every type written is needed");
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
