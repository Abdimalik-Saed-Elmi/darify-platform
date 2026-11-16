import {
  MembershipStatus,
  PlatformPaymentStatus,
  PlatformPaymentType,
  type Prisma,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  deriveMembershipStatus,
  getExpiringSoonDays,
} from "@/utils/company-access";
import { getOrCreatePlatformIntegrationSettings } from "@/utils/platform-integration-settings";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";

export type PaymentStatusLabel = "Paid" | "Pending" | "Overdue" | "None";

export function getMembershipStatus(
  endDate: Date,
  expiringSoonDays: number,
  storedStatus?: MembershipStatus,
): MembershipStatus {
  return deriveMembershipStatus(endDate, expiringSoonDays, storedStatus);
}

export async function getCompanyPaymentStatus(
  companyId: string,
): Promise<PaymentStatusLabel> {
  const latest = await prisma.platformPayment.findFirst({
    where: {
      companyId,
      type: { in: [PlatformPaymentType.SUBSCRIPTION, PlatformPaymentType.SETUP] },
    },
    orderBy: { createdAt: "desc" },
    select: { status: true, createdAt: true },
  });

  if (!latest) return "None";

  if (latest.status === PlatformPaymentStatus.PAID) return "Paid";
  if (latest.status === PlatformPaymentStatus.PENDING) {
    const daysSince = (Date.now() - latest.createdAt.getTime()) / (1000 * 60 * 60 * 24);
    return daysSince > 7 ? "Overdue" : "Pending";
  }

  return "None";
}

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

export async function createMembershipPeriod(input: {
  companyId: string;
  planId: string;
  startDate?: Date;
  tx?: Prisma.TransactionClient;
}) {
  const db = input.tx ?? prisma;
  const startDate = input.startDate ?? new Date();
  const endDate = addMonths(startDate, 1);
  const expiringSoonDays = await getExpiringSoonDays();
  const status = getMembershipStatus(endDate, expiringSoonDays);

  /*
   * A MEMBERSHIP IS PINNED TO THE PRICED VERSION IT JOINED ON (item 2, 16 November 2026; the owner,
   * PLATFORM.md section 3): "Changing a plan's price does not silently change what a company pays.
   * A price change creates a new version; existing companies stay on the version they joined on
   * until somebody moves them, deliberately, with a date."
   *
   * The newest version at this moment is the one being sold today, so that is what this company
   * joins on. A plan with no version at all - only possible for rows seeded before item 2 - leaves
   * the pin null rather than refusing the membership; the plan's own prices still read correctly,
   * and the Plans screen shows such a plan as v1.
   */
  const joinedOn = await db.subscriptionPlanVersion.findFirst({
    where: { planId: input.planId },
    orderBy: { version: "desc" },
    select: { id: true },
  });

  const membership = await db.companyMembership.create({
    data: {
      companyId: input.companyId,
      planId: input.planId,
      planVersionId: joinedOn?.id ?? null,
      startDate,
      endDate,
      status,
    },
    include: { plan: true },
  });

  await db.company.update({
    where: { id: input.companyId },
    data: {
      currentPlanId: input.planId,
      currentMembershipId: membership.id,
    },
  });

  return membership;
}

export async function extendMembershipPeriod(input: {
  companyId: string;
  planId?: string;
  startDate?: Date;
}) {
  const company = await prisma.company.findUnique({
    where: { id: input.companyId },
    select: {
      currentPlanId: true,
      currentMembership: {
        select: { planId: true, endDate: true, status: true },
      },
    },
  });

  if (!company) throw new Error("Company not found");

  const planId =
    input.planId ?? company.currentPlanId ?? company.currentMembership?.planId;
  if (!planId) throw new Error("No plan assigned to company");

  const now = new Date();
  const currentEnd = company.currentMembership?.endDate;
  const startDate =
    input.startDate ??
    (currentEnd && currentEnd > now ? currentEnd : now);

  return createMembershipPeriod({
    companyId: input.companyId,
    planId,
    startDate,
  });
}

export async function refreshMembershipStatuses(companyId?: string) {
  const expiringSoonDays = await getExpiringSoonDays();
  const memberships = await prisma.companyMembership.findMany({
    where: {
      ...(companyId ? { companyId } : {}),
      status: {
        notIn: [MembershipStatus.CANCELLED, MembershipStatus.EXPIRED],
      },
    },
    select: { id: true, endDate: true, status: true },
  });

  for (const m of memberships) {
    const next = getMembershipStatus(m.endDate, expiringSoonDays, m.status);
    if (next !== m.status) {
      await prisma.companyMembership.update({
        where: { id: m.id },
        data: { status: next },
      });
    }
  }
}

/** All companies (scheduler), or only `companyId` (a company admin's Run now). */
export async function processExpiredMemberships(opts?: {
  companyId?: string;
}): Promise<{
  expired: number;
  disabled: number;
  errors: string[];
}> {
  const settings = await getOrCreatePlatformIntegrationSettings();
  const now = new Date();
  const errors: string[] = [];
  let expired = 0;
  let disabled = 0;

  const overdue = await prisma.companyMembership.findMany({
    where: {
      endDate: { lt: now },
      status: { notIn: [MembershipStatus.EXPIRED, MembershipStatus.CANCELLED] },
      ...(opts?.companyId ? { companyId: opts.companyId } : {}),
    },
    include: {
      company: { select: { id: true, name: true, isActive: true } },
    },
  });

  for (const membership of overdue) {
    try {
      await prisma.companyMembership.update({
        where: { id: membership.id },
        data: { status: MembershipStatus.EXPIRED },
      });
      expired++;

      await createAuditLog({
        action: "MEMBERSHIP_EXPIRED",
        entityType: "CompanyMembership",
        entityId: membership.id,
        companyId: membership.companyId,
        companyName: membership.company.name,
        description: `Membership expired for ${membership.company.name}`,
        metadata: { membershipId: membership.id, endDate: membership.endDate },
      });

      if (settings.autoDisableOnExpiry && membership.company.isActive) {
        await prisma.company.update({
          where: { id: membership.companyId },
          data: { isActive: false },
        });
        disabled++;

        await createAuditLog({
          action: "COMPANY_AUTO_DISABLED",
          entityType: "Company",
          entityId: membership.companyId,
          companyId: membership.companyId,
          companyName: membership.company.name,
          description: `Company auto-disabled on membership expiry`,
          metadata: { membershipId: membership.id },
        });
      }
    } catch (e) {
      errors.push(
        e instanceof Error ? e.message : `Failed for membership ${membership.id}`,
      );
    }
  }

  return { expired, disabled, errors };
}

export async function handleSubscriptionPaymentCompleted(paymentId: string) {
  const payment = await prisma.platformPayment.findUnique({
    where: { id: paymentId },
    include: { company: { select: { id: true, currentPlanId: true } } },
  });

  if (!payment || payment.status !== PlatformPaymentStatus.PAID) return null;
  if (payment.type !== PlatformPaymentType.SUBSCRIPTION) return null;

  const planId = payment.company.currentPlanId;
  if (!planId) return null;

  const membership = await extendMembershipPeriod({
    companyId: payment.companyId,
    planId,
  });

  await prisma.platformPayment.update({
    where: { id: paymentId },
    data: { membershipId: membership.id },
  });

  return membership;
}
