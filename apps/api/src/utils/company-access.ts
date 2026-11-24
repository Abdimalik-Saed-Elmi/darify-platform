import { MembershipStatus, UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import { getOrCreatePlatformIntegrationSettings } from "@/utils/platform-integration-settings";

export type CompanyAccessInfo = {
  readOnly: boolean;
  reason?: string;
  membershipStatus?: MembershipStatus;
};

export async function getExpiringSoonDays(): Promise<number> {
  const settings = await getOrCreatePlatformIntegrationSettings();
  return settings.expiringSoonDays ?? 5;
}

export function deriveMembershipStatus(
  endDate: Date,
  expiringSoonDays: number,
  storedStatus?: MembershipStatus,
): MembershipStatus {
  const now = new Date();
  if (endDate < now) {
    return MembershipStatus.EXPIRED;
  }

  // A cancelled membership keeps access until its paid period ends (S6).
  if (storedStatus === MembershipStatus.CANCELLED) {
    return MembershipStatus.CANCELLED;
  }

  const threshold = new Date(now);
  threshold.setDate(threshold.getDate() + expiringSoonDays);

  if (endDate <= threshold) {
    return MembershipStatus.EXPIRING_SOON;
  }

  return MembershipStatus.ACTIVE;
}

export async function resolveCompanyAccess(
  companyId: string,
): Promise<CompanyAccessInfo> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: {
      isActive: true,
      isDeleted: true,
      currentMembership: {
        select: {
          status: true,
          endDate: true,
        },
      },
    },
  });

  if (!company || company.isDeleted) {
    return { readOnly: true, reason: "COMPANY_NOT_FOUND" };
  }

  if (!company.isActive) {
    return { readOnly: true, reason: "COMPANY_DISABLED" };
  }

  const membership = company.currentMembership;
  if (!membership) {
    return { readOnly: false };
  }

  const expiringSoonDays = await getExpiringSoonDays();
  const status = deriveMembershipStatus(
    membership.endDate,
    expiringSoonDays,
    membership.status,
  );

  if (status === MembershipStatus.EXPIRED) {
    return {
      readOnly: true,
      reason: "MEMBERSHIP_EXPIRED",
      membershipStatus: status,
    };
  }

  return { readOnly: false, membershipStatus: status };
}

export async function resolveCompanyAccessForUser(input: {
  role: UserRole;
  companyId?: string | null;
  companyIsActive?: boolean | null;
}): Promise<CompanyAccessInfo> {
  if (input.role === UserRole.GLOBAL_ADMIN || !input.companyId) {
    return { readOnly: false };
  }

  if (input.companyIsActive === false) {
    return { readOnly: true, reason: "COMPANY_DISABLED" };
  }

  return resolveCompanyAccess(input.companyId);
}
