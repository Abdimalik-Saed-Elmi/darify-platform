import prisma from "@/lib/prisma";

/**
 * Active building IDs from StaffAssignment (MANAGER / operational staff), IN CREATION ORDER.
 *
 * The order is part of the answer: login hands this array to the web session, which takes
 * `buildingIds[0]` as the manager's DEFAULT building (apps/web/app/api/auth/[...nextauth]/AuthOptions.ts:368-369),
 * and the manager scope reads `buildingIds[0]` too (ExpenseController.ts:701,
 * dashboard-financials.service.ts:66, maintenance-summary.service.ts:35).
 *
 * Ticket 58: this read had NO orderBy. MongoDB answered in RecordId (insertion) order and was stable
 * (12 of 12 reads, through StaffAssignment_userId_idx on the fixture and a collection scan on a lane
 * copy). PostgreSQL broke the tie by physical row layout and was NOT stable within one database - 55 vs
 * 5 in 60 reads on a fresh core-manager build - so a manager's default building could change between two
 * logins. `createdAt` ascending is MongoDB's observed order on the fixture and is carried value-for-value
 * by the migration, so both sides answer it wherever createdAt differs. `id` only makes the order TOTAL;
 * it does NOT reproduce MongoDB when two rows share a createdAt millisecond: MongoDB's `id` is the
 * ObjectId (insertion order), PostgreSQL's is a derived/cuid id whose order is unrelated, so in that exact
 * tie the two sides can name different default buildings - deterministically now, but not alike. The
 * fixture has no such tie; whether production does is owner issue #44.
 * Measured: docs/docs/findings/M2-core-manager-tie58-1202/buildingids-order/.
 */
export async function resolveStaffBuildingIdsForUser(
  userId: string,
): Promise<string[]> {
  const rows = await prisma.staffAssignment.findMany({
    where: {
      userId,
      isDeleted: false,
      isActive: true,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { buildingId: true },
  });
  return [...new Set(rows.map((r) => r.buildingId))];
}
