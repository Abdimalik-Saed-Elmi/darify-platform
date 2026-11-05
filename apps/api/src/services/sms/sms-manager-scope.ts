import type { Prisma } from "@prisma/client";
import { LeaseStatus } from "@prisma/client";

/**
 * SMS rows visible to a building manager: denormalized building, batch building,
 * or recipient user linked to an active lease in scoped buildings.
 */
export function managerScopedSmsWhere(
  buildingIds: string[],
): Prisma.SmsMessageWhereInput {
  if (!buildingIds.length) {
    return { createdAt: { lt: new Date(0) } };
  }

  return {
    OR: [
      { buildingId: { in: buildingIds } },
      { batch: { buildingId: { in: buildingIds } } },
      {
        AND: [
          { userId: { not: null } },
          {
            user: {
              is: {
                tenantProfiles: {
                  some: {
                    isDeleted: false,
                    isActive: true,
                    leaseTenants: {
                      some: {
                        isDeleted: false,
                        isActive: true,
                        lease: {
                          isDeleted: false,
                          status: LeaseStatus.ACTIVE,
                          unit: {
                            isDeleted: false,
                            buildingId: { in: buildingIds },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    ],
  };
}
