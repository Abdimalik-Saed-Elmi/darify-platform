import type { Prisma } from "@prisma/client";
import { LeaseStatus } from "@prisma/client";

/**
 * What a building manager may read under SMS (round 10 H2, option b: read-only). The scope is
 * the manager's Buildings from StaffAssignment, and it is applied here, in the service layer,
 * not only at the route: every list the manager section reads goes through one of these.
 *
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

/** Batches a building manager may read: sent to one of their Buildings, or holding a message they may read. */
export function managerScopedSmsBatchWhere(
  companyId: string,
  buildingIds: string[],
): Prisma.SmsBatchWhereInput {
  if (!buildingIds.length) {
    return { companyId, createdAt: { lt: new Date(0) } };
  }
  return {
    companyId,
    OR: [
      { buildingId: { in: buildingIds } },
      {
        messages: {
          some: {
            companyId,
            AND: [managerScopedSmsWhere(buildingIds)],
          },
        },
      },
    ],
  };
}

/** Recipients a building manager may see: logins of Tenants on an active Lease in their Buildings. */
export function managerScopedSmsRecipientWhere(
  buildingIds: string[],
): Prisma.UserWhereInput {
  if (!buildingIds.length) {
    return { createdAt: { lt: new Date(0) } };
  }
  return {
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
              unit: { isDeleted: false, buildingId: { in: buildingIds } },
            },
          },
        },
      },
    },
  };
}
