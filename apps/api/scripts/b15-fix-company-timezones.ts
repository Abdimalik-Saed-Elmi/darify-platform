/**
 * Brief 15 A, the one-time time zone fix (round 10 R10-R8(a)). Sets every Company whose
 * `timezone` is missing or not on the list (Intl.supportedValuesOf("timeZone") plus UTC, exact
 * case) to Africa/Mogadishu, the zone its books were already read in, with one AuditLog line per
 * Company in the same transaction. Idempotent: a second run finds nothing to fix and writes nothing.
 * Soft-deleted Companies are included (ADR-030).
 *
 * Usage (from the API root):
 *   npx ts-node -r tsconfig-paths/register scripts/b15-fix-company-timezones.ts [--dry-run]   (or DRY_RUN=1)
 * Golden-master hook: part of scripts/b15-tz-hook.ts.
 */
import "dotenv/config";
import { fixCompanyTimeZones, type TimeZoneFixDb } from "../src/areas/platform/company-time-zone-fix";

/** GM_BEFORE_EXERCISE hook form. */
export default async function hook(client: unknown): Promise<void> {
  await fixCompanyTimeZones(client as TimeZoneFixDb, { dryRun: false, log: (m) => console.log(`    ${m}`) });
}

if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";
  (async () => {
    // Imported here, not at the top, so the golden-master hook uses only the harness's client.
    const prisma = (await import("../src/lib/prisma")).default;
    try {
      await fixCompanyTimeZones(prisma as unknown as TimeZoneFixDb, { dryRun, log: console.log });
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  })();
}
