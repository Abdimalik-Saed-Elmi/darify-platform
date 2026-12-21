import {
  MembershipStatus,
  PlatformPaymentStatus,
  PlatformPaymentType,
  type Prisma,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { usePostgres } from "@/lib/db-provider";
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

/**
 * THE MEMBERSHIP A COMPANY IS ON - ONE ANSWER, SHARED (the review's fifth pass).
 *
 * `createMembershipPeriod` and the sale guard in MembershipController each had their own reading of
 * "current": the guard looked only at `company.currentMembershipId`, this service fell back to the
 * latest membership by `startDate` when that was null. `purge-company-data.ts` nulls that pointer for
 * every company, so the two readings parted company in ordinary data - and assigning the same plan to
 * a company with a null pointer slipped past the guard and re-priced it. Two readings of one word is
 * how a guard and the thing it guards drift apart, so there is one reading and both call it.
 *
 * The by-id read is scoped by `companyId` as well: an id from one company must never resolve against
 * another's membership.
 */
export async function currentOrLatestMembership(
  db: { company: { findFirst: (args: unknown) => Promise<{ currentMembershipId: string | null } | null> }; companyMembership: { findFirst: (args: unknown) => Promise<MembershipPin | null> } },
  companyId: string,
): Promise<MembershipPin | null> {
  const company = (await db.company.findFirst({ where: { id: companyId }, select: { currentMembershipId: true } })) as
    | { currentMembershipId: string | null }
    | null;
  if (company?.currentMembershipId) {
    const byId = await db.companyMembership.findFirst({
      where: { id: company.currentMembershipId, companyId },
      select: { id: true, planId: true, planVersionId: true, status: true, endDate: true },
    });
    if (byId) return byId;
  }
  return db.companyMembership.findFirst({
    where: { companyId },
    orderBy: { startDate: "desc" },
    select: { id: true, planId: true, planVersionId: true, status: true, endDate: true },
  });
}

export type MembershipPin = {
  id: string;
  planId: string;
  planVersionId: string | null;
  status?: string;
  endDate?: Date | null;
};

export async function createMembershipPeriod(input: {
  companyId: string;
  planId: string;
  /**
   * WHY THIS PERIOD IS BEING CREATED, STATED BY THE CALLER (the ledger review's third pass).
   *
   * - `"renew"` - the same arrangement continuing. The company keeps the plan version it agreed to.
   * - `"sell"`  - a plan being sold to this company. It takes the version on sale today.
   *
   * It is a parameter because three attempts to INFER it were all wrong, and the last one was wrong
   * in the ordinary case: a monthly period ends before the renewal is paid, the status flips to
   * EXPIRED the moment `endDate` passes, and a company paying three days late was re-pinned and
   * charged 200 where 100 was agreed. The caller knows which of the two it is doing; the service
   * cannot tell, and guessing is what kept breaking the owner's rule - "existing companies stay on
   * the version they joined on until somebody moves them, deliberately, with a date".
   */
  intent: "renew" | "sell";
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
  /*
   * A RENEWAL CARRIES THE PIN FORWARD - FROM THE MEMBERSHIP THE COMPANY IS ON, AND NOTHING ELSE
   * (the ledger review, finding 3, and its review of my first attempt at it).
   *
   * This function runs when a company joins AND on every renewal - `extendMembershipPeriod` and the
   * two payment callbacks. Taking "the newest version at this moment" every time meant the month
   * rolling over, or a payment landing, moved the company to today's price; the owner's rule is that
   * they stay on what they joined "until somebody moves them, deliberately, with a date", and a
   * payment callback is not somebody.
   *
   * My first fix carried the pin forward from ANY pinned membership this company had ever held on
   * the plan, and the reviewer broke it in two ways:
   *
   *   - a company that LEFT Growth, came back after a re-price and was re-sold Growth got the old
   *     version resurrected - it paid 100 where today's price is 200. Re-selling is a sale, not a
   *     renewal. So only the membership the company is currently ON can hand its pin forward.
   *   - a company whose membership is UNPINNED (one of the legacy rows) fell through to "newest
   *     version" and was silently pinned at today's price - so the deliberate 409 that refuses to
   *     charge it would self-heal at the next renewal and then charge it the new price. A null pin is
   *     carried forward as null: it stays refused until a person backfills it, which is the whole
   *     point of refusing.
   */
  /*
   * THE PIN FOLLOWS THE INTENT.
   *
   * A renewal keeps what the company agreed to - the pin on the membership it is on, carried forward
   * EXACTLY, a null included, so a company the charge path refuses stays refused rather than being
   * quietly minted a pin at today's price. A sale takes the version on sale today.
   *
   * The history of this block is worth leaving here, because it is three wrong answers to one
   * question: "the newest version every time" (a renewal moved the bill), "any pinned membership this
   * company ever had" (a re-sale resurrected an old price), and "a membership that has not ended" (a
   * client paying late was treated as a new sale). The caller knows. Ask the caller.
   */
  const previous = await currentOrLatestMembership(db as never, input.companyId);

  const carryForward = input.intent === "renew" && !!previous && previous.planId === input.planId;
  const joinedOn = carryForward
    ? previous!.planVersionId
      ? { id: previous!.planVersionId }
      : null
    : await db.subscriptionPlanVersion.findFirst({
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
  tx?: Prisma.TransactionClient;
}) {
  const company = await (input.tx ?? prisma).company.findUnique({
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
    // Extending is renewing, whether the client paid early, on time or late.
    intent: "renew",
    startDate,
    tx: input.tx,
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

/**
 * A PLATFORM PAYMENT IS PAID ONCE, AND BUYS ITS MEMBERSHIP ONCE, whoever says so first: WaafiPay's callback, a person's
 * "mark paid", or both at the same moment. Marking it paid is a conditional write in the transaction that makes the
 * membership, so either both are there or neither. Already paid: the payment and the membership it bought, unchanged.
 * Null when the payment does not exist, or is not `companyId`'s.
 */
export async function completePlatformPayment(input: { paymentId: string; companyId?: string; referenceId?: string }) {
  const mine = { id: input.paymentId, ...(input.companyId ? { companyId: input.companyId } : {}) };
  const work = async (tx: Prisma.TransactionClient) => {
    const marked = await tx.platformPayment.updateMany({
      where: { ...mine, status: { not: PlatformPaymentStatus.PAID } },
      data: {
        status: PlatformPaymentStatus.PAID,
        completedAt: new Date(),
        ...(input.referenceId ? { referenceId: input.referenceId } : {}),
      },
    });
    const payment = await tx.platformPayment.findFirst({ where: mine });
    if (!payment) return null;
    if (marked.count === 0) {
      const bought = payment.membershipId
        ? await tx.companyMembership.findUnique({ where: { id: payment.membershipId }, include: { plan: true } })
        : null;
      return { payment, membership: bought, paidNow: false };
    }

    const company = await tx.company.findUnique({ where: { id: payment.companyId }, select: { currentPlanId: true } });
    if (payment.type !== PlatformPaymentType.SUBSCRIPTION || !company?.currentPlanId) {
      return { payment, membership: null, paidNow: true };
    }
    const membership = await extendMembershipPeriod({ companyId: payment.companyId, planId: company.currentPlanId, tx });
    await tx.platformPayment.update({ where: { id: payment.id }, data: { membershipId: membership.id } });
    return { payment, membership, paidNow: true };
  };

  // Two at once: the database refuses the second writer (P2034), which then runs again and finds it paid. The books'
  // runner does the same for money documents; billing does not import the books.
  for (let attempt = 1; ; attempt++) {
    try {
      // The types are the MongoDB client's, which has no isolation level.
      return await prisma.$transaction(work, usePostgres ? ({ isolationLevel: "RepeatableRead" } as object) : undefined);
    } catch (err) {
      if ((err as { code?: unknown } | null)?.code !== "P2034" || attempt >= 5) throw err;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 20 * attempt));
    }
  }
}
