import {
  LeaseStatus,
  UserRole,
  SmsRecipientScope,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { normalizeSmsPhone } from "@/services/sms/hormuud.client";

export type ResolvedSmsRecipient = {
  phoneRaw: string;
  userId?: string;
};

function pushDeduped(
  map: Map<string, ResolvedSmsRecipient>,
  phoneRaw: string,
  userId?: string,
) {
  const n = normalizeSmsPhone(phoneRaw);
  if (!n) return;
  const key = n;
  if (!map.has(key)) {
    map.set(key, { phoneRaw, userId });
  }
}

export async function resolveSmsRecipients(input: {
  companyId: string;
  scope: SmsRecipientScope;
  buildingId?: string | null;
  manualNumbers?: string[] | null;
  userIds?: string[] | null;
}): Promise<ResolvedSmsRecipient[]> {
  const map = new Map<string, ResolvedSmsRecipient>();

  switch (input.scope) {
    case SmsRecipientScope.ALL_TENANTS: {
      const tenants = await prisma.tenant.findMany({
        where: {
          companyId: input.companyId,
          isDeleted: false,
          isActive: true,
        },
        select: {
          contactPhone: true,
          userId: true,
          user: { select: { phone: true } },
        },
      });
      for (const t of tenants) {
        const phone = t.user?.phone?.trim() || t.contactPhone?.trim();
        if (phone) pushDeduped(map, phone, t.userId ?? undefined);
      }
      break;
    }
    case SmsRecipientScope.BUILDING_TENANTS: {
      if (!input.buildingId) break;
      const leases = await prisma.lease.findMany({
        where: {
          companyId: input.companyId,
          isDeleted: false,
          status: LeaseStatus.ACTIVE,
          unit: { buildingId: input.buildingId, isDeleted: false },
        },
        select: {
          tenants: {
            where: { isDeleted: false, isActive: true },
            select: {
              tenant: {
                select: {
                  contactPhone: true,
                  userId: true,
                  user: { select: { phone: true } },
                },
              },
            },
          },
        },
      });
      for (const lease of leases) {
        for (const lt of lease.tenants) {
          const t = lt.tenant;
          const phone = t.user?.phone?.trim() || t.contactPhone?.trim();
          if (phone) pushDeduped(map, phone, t.userId ?? undefined);
        }
      }
      break;
    }
    case SmsRecipientScope.OWNERS: {
      const users = await prisma.user.findMany({
        where: {
          companyId: input.companyId,
          isDeleted: false,
          isActive: true,
          role: UserRole.PROPERTY_OWNER,
        },
        select: { id: true, phone: true },
      });
      for (const u of users) {
        if (u.phone?.trim()) pushDeduped(map, u.phone.trim(), u.id);
      }
      break;
    }
    case SmsRecipientScope.STAFF: {
      const assignmentIds = await prisma.staffAssignment.findMany({
        where: {
          companyId: input.companyId,
          isDeleted: false,
          isActive: true,
        },
        select: { userId: true },
      });
      const roleUsers = await prisma.user.findMany({
        where: {
          companyId: input.companyId,
          isDeleted: false,
          isActive: true,
          role: { in: [UserRole.ADMIN, UserRole.MANAGER] },
        },
        select: { id: true, phone: true },
      });
      const ids = new Set<string>();
      for (const a of assignmentIds) ids.add(a.userId);
      for (const u of roleUsers) ids.add(u.id);

      const merged = await prisma.user.findMany({
        where: {
          id: { in: [...ids] },
          companyId: input.companyId,
          isDeleted: false,
          isActive: true,
        },
        select: { id: true, phone: true },
      });
      for (const u of merged) {
        if (u.phone?.trim()) pushDeduped(map, u.phone.trim(), u.id);
      }
      break;
    }
    case SmsRecipientScope.MANUAL: {
      for (const raw of input.manualNumbers ?? []) {
        pushDeduped(map, raw.trim());
      }
      break;
    }
    case SmsRecipientScope.SELECTED_USERS: {
      const ids = [...new Set(input.userIds ?? [])].filter(Boolean);
      if (!ids.length) break;
      const users = await prisma.user.findMany({
        where: {
          id: { in: ids },
          companyId: input.companyId,
          isDeleted: false,
          isActive: true,
        },
        select: { id: true, phone: true },
      });
      for (const u of users) {
        if (u.phone?.trim()) pushDeduped(map, u.phone.trim(), u.id);
      }
      break;
    }
    default:
      break;
  }

  return [...map.values()];
}
