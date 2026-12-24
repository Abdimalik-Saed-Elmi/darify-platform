import type { Prisma } from "@prisma/client";
import { LeaseStatus } from "@prisma/client";
import { nullOrUnsetArms } from "@/utils/mongo-filters";

/**
 * What a building manager may read under SMS (round 10 H2, option b: read-only). The scope is
 * the manager's Buildings from StaffAssignment, and it is applied here, in the service layer,
 * not only at the route: every list the manager section reads goes through one of these.
 *
 * SMS rows visible to a building manager: denormalized building, batch building, or, when
 * neither the row nor its batch names a Building, a recipient user linked to an active lease in
 * scoped buildings. A row that names a Building is that Building's alone, whoever received it.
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
          { OR: nullOrUnsetArms("buildingId", "SmsMessage") },
          { OR: [...nullOrUnsetArms("batchId", "SmsMessage"), { batch: { OR: nullOrUnsetArms("buildingId", "SmsBatch") } }] },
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

/** Batches a building manager may read: sent to one of their Buildings, or sent to no Building and holding a message they may read. */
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
        AND: [{ OR: nullOrUnsetArms("buildingId", "SmsBatch") }],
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
