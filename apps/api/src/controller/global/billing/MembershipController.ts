import { Request, Response } from "express";
import {
  PlatformPaymentMethod,
  PlatformPaymentStatus,
  PlatformPaymentType,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  createMembershipPeriod,
  extendMembershipPeriod,
  getCompanyPaymentStatus,
  handleSubscriptionPaymentCompleted,
  refreshMembershipStatuses,
} from "@/services/membership.service";
import { createPlatformPayment } from "@/services/platform-payment.service";
import { applyPromoDiscount } from "@/services/promo-code.service";
import { getExpiringSoonDays } from "@/utils/company-access";
import {
  assignPlanSchema,
  extendMembershipSchema,
  oneTimePaymentSchema,
} from "@/validation/global/subscription/SubscriptionValidation";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { liveBuildingAndUnitCounts } from "@/controller/global/company/company-core-lists";

export const getCompaniesBilling = async (_req: Request, res: Response) => {
  try {
    const expiringSoonDays = await getExpiringSoonDays();

    const found = await prisma.company.findMany({
      where: { isDeleted: false },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
        currentPlanId: true,
        currentMembershipId: true,
        currentPlan: {
          select: {
            id: true,
            name: true,
            monthlyPrice: true,
            maxBuildings: true,
            maxUnits: true,
            maxStaffUsers: true,
          },
        },
        currentMembership: {
          select: {
            id: true,
            startDate: true,
            endDate: true,
            status: true,
          },
        },
        _count: {
          select: {
            users: {
              where: {
                isDeleted: false,
                role: { in: ["ADMIN", "MANAGER", "PROPERTY_OWNER"] },
              },
            },
          },
        },
      },
    });

    // Live Buildings and Units are counted by companyId: core holds no relation to Company (Q4-14).
    const countsOf = await liveBuildingAndUnitCounts(found.map((c) => c.id));
    const companies = found.map((c) => ({ ...c, _count: { ...countsOf(c.id), users: c._count.users } }));

    const enriched = await Promise.all(
      companies.map(async (c) => {
        const paymentStatus = await getCompanyPaymentStatus(c.id);
        let membershipStatus = c.currentMembership?.status;
        if (c.currentMembership) {
          const { deriveMembershipStatus } = await import("@/utils/company-access");
          membershipStatus = deriveMembershipStatus(
            c.currentMembership.endDate,
            expiringSoonDays,
            c.currentMembership.status,
          );
        }

        return {
          ...c,
          staffCount: c._count.users,
          buildingCount: c._count.buildings,
          unitCount: c._count.units,
          paymentStatus,
          membershipStatus,
        };
      }),
    );

    return res.status(200).json({ success: true, data: enriched });
  } catch (error) {
    console.error("getCompaniesBilling", error);
    return res.status(500).json({ success: false, error: "Failed to fetch billing data" });
  }
};

export const assignPlanToCompany = async (req: Request, res: Response) => {
  try {
    const parsed = assignPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }

    const company = await prisma.company.findFirst({
      where: { id: req.params.id, isDeleted: false },
    });
    if (!company) {
      return res.status(404).json({ success: false, error: "Company not found" });
    }

    // A retired plan cannot be sold to anybody new (the owner, PLATFORM.md section 3, rule 1:
    // "new companies cannot pick it, existing companies keep it"), so it is refused HERE rather
    // than merely hidden on a screen.
    const plan = await prisma.subscriptionPlan.findFirst({
      where: { id: parsed.data.planId, isDeleted: false, isActive: true, retiredAt: null },
    });
    if (!plan) {
      return res.status(404).json({ success: false, error: "Plan not found, or retired and no longer sold" });
    }

    const membership = await createMembershipPeriod({
      companyId: company.id,
      planId: plan.id,
      startDate: parsed.data.startDate,
    });

    await prisma.company.update({
      where: { id: company.id },
      data: {
        maxBuildings: plan.maxBuildings >= 0 ? plan.maxBuildings : company.maxBuildings,
      },
    });

    await createAuditLog({
      action: "PLAN_ASSIGNED",
      entityType: "Company",
      entityId: company.id,
      companyId: company.id,
      companyName: company.name,
      description: `Assigned plan ${plan.name} to ${company.name}`,
      newData: { planId: plan.id, membershipId: membership.id },
    });

    return res.status(200).json({ success: true, data: membership });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to assign plan";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const extendCompanyMembership = async (req: Request, res: Response) => {
  try {
    const parsed = extendMembershipSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }

    const membership = await extendMembershipPeriod({
      companyId: req.params.id,
      planId: parsed.data.planId,
    });

    await refreshMembershipStatuses(req.params.id);

    return res.status(200).json({ success: true, data: membership });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to extend membership";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const getCompanyMemberships = async (req: Request, res: Response) => {
  try {
    const memberships = await prisma.companyMembership.findMany({
      where: { companyId: req.params.id },
      orderBy: { startDate: "desc" },
      include: {
        plan: { select: { id: true, name: true, monthlyPrice: true } },
        platformPayments: {
          select: { id: true, amount: true, status: true, type: true, createdAt: true },
        },
      },
    });
    return res.status(200).json({ success: true, data: memberships });
  } catch (error) {
    console.error("getCompanyMemberships", error);
    return res.status(500).json({ success: false, error: "Failed to fetch memberships" });
  }
};

export const recordOneTimePayment = async (req: Request, res: Response) => {
  try {
    const parsed = oneTimePaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }

    const company = await prisma.company.findFirst({
      where: { id: req.params.id, isDeleted: false },
    });
    if (!company) {
      return res.status(404).json({ success: false, error: "Company not found" });
    }

    const payment = await createPlatformPayment({
      companyId: company.id,
      type: PlatformPaymentType.ONE_TIME,
      amount: parsed.data.amount,
      method: PlatformPaymentMethod.MANUAL,
      promoCodeId: parsed.data.promoCodeId,
      notes: parsed.data.notes,
      status: parsed.data.markPaid
        ? PlatformPaymentStatus.PAID
        : PlatformPaymentStatus.PENDING,
    });

    return res.status(201).json({ success: true, data: payment });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to record payment";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const createSubscriptionPaymentIntent = async (req: Request, res: Response) => {
  try {
    const company = await prisma.company.findFirst({
      where: { id: req.params.id, isDeleted: false },
      include: { currentPlan: true },
    });
    if (!company?.currentPlan) {
      return res.status(400).json({ success: false, error: "Company has no assigned plan" });
    }

    let amount = company.currentPlan.monthlyPrice;
    let promoCodeId: string | undefined;
    if (req.body?.promoCodeId) {
      const preview = await applyPromoDiscount({
        promoCodeId: req.body.promoCodeId,
        companyId: company.id,
        amount,
      });
      amount = preview.finalAmount;
      promoCodeId = preview.promoCodeId;
    }

    const payment = await createPlatformPayment({
      companyId: company.id,
      type: PlatformPaymentType.SUBSCRIPTION,
      amount,
      promoCodeId,
      method: PlatformPaymentMethod.MANUAL,
      status: PlatformPaymentStatus.PENDING,
    });

    return res.status(201).json({ success: true, data: payment });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to create payment";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const markSubscriptionPaymentPaid = async (req: Request, res: Response) => {
  try {
    const paymentId = req.params.paymentId;
    const payment = await prisma.platformPayment.update({
      where: { id: paymentId },
      data: {
        status: PlatformPaymentStatus.PAID,
        completedAt: new Date(),
      },
    });

    const membership = await handleSubscriptionPaymentCompleted(payment.id);

    return res.status(200).json({ success: true, data: { payment, membership } });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to mark payment paid";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const getBillingSettings = async (_req: Request, res: Response) => {
  try {
    const { getOrCreatePlatformIntegrationSettings } = await import(
      "@/utils/platform-integration-settings"
    );
    const settings = await getOrCreatePlatformIntegrationSettings();
    return res.status(200).json({
      success: true,
      data: {
        autoDisableOnExpiry: settings.autoDisableOnExpiry,
        expiringSoonDays: settings.expiringSoonDays,
      },
    });
  } catch (error) {
    console.error("getBillingSettings", error);
    return res.status(500).json({ success: false, error: "Failed to fetch billing settings" });
  }
};

export const putBillingSettings = async (req: Request, res: Response) => {
  try {
    const { billingSettingsSchema } = await import(
      "@/validation/global/subscription/SubscriptionValidation"
    );
    const parsed = billingSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }

    const { getOrCreatePlatformIntegrationSettings } = await import(
      "@/utils/platform-integration-settings"
    );
    const existing = await getOrCreatePlatformIntegrationSettings();
    const updated = await prisma.platformIntegrationSettings.update({
      where: { id: existing.id },
      data: parsed.data,
    });

    return res.status(200).json({
      success: true,
      data: {
        autoDisableOnExpiry: updated.autoDisableOnExpiry,
        expiringSoonDays: updated.expiringSoonDays,
      },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to update billing settings";
    return res.status(400).json({ success: false, error: msg });
  }
};
