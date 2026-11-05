/**
 * Legacy: migrated managers from User.buildingId into StaffAssignment before User.buildingId was removed.
 * Schema no longer has User.buildingId — this script is a no-op kept for documentation / npm script compatibility.
 *
 * Usage:
 *   npm run db:backfill:staff-assignments
 */
import "dotenv/config";

async function main() {
  console.log(
    "[backfill-staff-assignments] No-op: User.buildingId was removed; use StaffAssignment via admin APIs.",
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
