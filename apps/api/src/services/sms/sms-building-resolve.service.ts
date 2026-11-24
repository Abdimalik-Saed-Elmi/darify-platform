import { LeaseStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  RELATED_ENTITY_INVOICE,
  RELATED_ENTITY_LEASE,
  RELATED_ENTITY_MAINTENANCE_REQUEST,
  RELATED_ENTITY_RENT_PAYMENT,
  RELATED_ENTITY_RENT_SCHEDULE,
} from "@/constants/notification-entities";

export async function resolveBuildingIdFromRelatedEntity(
  companyId: string,
  relatedEntityType: string | null | undefined,
  relatedEntityId: string | null | undefined,
): Promise<string | null> {
  if (!relatedEntityType?.trim() || !relatedEntityId?.trim()) return null;

  switch (relatedEntityType.trim()) {
    case RELATED_ENTITY_LEASE: {
      const lease = await prisma.lease.findFirst({
        where: { id: relatedEntityId, companyId, isDeleted: false },
        select: { unit: { select: { buildingId: true } } },
      });
      return lease?.unit?.buildingId ?? null;
    }
    case RELATED_ENTITY_RENT_SCHEDULE: {
      const row = await prisma.rentSchedule.findFirst({
        where: { id: relatedEntityId, companyId, isDeleted: false },
        select: {
          lease: {
            select: {
              unit: { select: { buildingId: true } },
            },
          },
        },
      });
      return row?.lease?.unit?.buildingId ?? null;
    }
    case RELATED_ENTITY_RENT_PAYMENT: {
      // Rent Payments were removed (ADR 0001); legacy links resolve via the Payment.
      const row = await prisma.financialPayment.findFirst({
        where: { id: relatedEntityId, companyId, isDeleted: false },
        select: { unit: { select: { buildingId: true } } },
      });
      return row?.unit?.buildingId ?? null;
    }
    case RELATED_ENTITY_MAINTENANCE_REQUEST: {
      const row = await prisma.maintenanceRequest.findFirst({
        where: { id: relatedEntityId, companyId, isDeleted: false },
        select: { buildingId: true },
      });
      return row?.buildingId ?? null;
    }
    case RELATED_ENTITY_INVOICE: {
      const row = await prisma.invoice.findFirst({
        where: { id: relatedEntityId, companyId, isDeleted: false },
        select: { buildingId: true, unit: { select: { buildingId: true } } },
      });
      return row?.buildingId ?? row?.unit?.buildingId ?? null;
    }
    default:
      return null;
  }
}

/** Primary tenant's active lease unit building for manual SMS to a user. */
export async function resolveBuildingIdForTenantUser(
  companyId: string,
  userId: string,
): Promise<string | null> {
  const tenant = await prisma.tenant.findFirst({
    where: {
      companyId,
      userId,
      isDeleted: false,
      isActive: true,
    },
    select: {
      leaseTenants: {
        where: {
          isDeleted: false,
          isActive: true,
          lease: {
            isDeleted: false,
            status: LeaseStatus.ACTIVE,
          },
        },
        take: 1,
        select: {
          lease: {
            select: {
              unit: { select: { buildingId: true } },
            },
          },
        },
      },
    },
  });
  const lt = tenant?.leaseTenants?.[0];
  return lt?.lease?.unit?.buildingId ?? null;
}
