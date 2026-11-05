import prisma from "@/lib/prisma";

/** Active building IDs from StaffAssignment (MANAGER / operational staff). */
export async function resolveStaffBuildingIdsForUser(
  userId: string,
): Promise<string[]> {
  const rows = await prisma.staffAssignment.findMany({
    where: {
      userId,
      isDeleted: false,
      isActive: true,
    },
    select: { buildingId: true },
  });
  return [...new Set(rows.map((r) => r.buildingId))];
}
