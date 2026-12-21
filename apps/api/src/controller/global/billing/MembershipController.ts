import { Request, Response } from "express";
import {
  PlatformPaymentMethod,
  PlatformPaymentStatus,
  PlatformPaymentType,
  WaafiPayTransactionStatus,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  createMembershipPeriod,
  extendMembershipPeriod,
  completePlatformPayment,
  getCompanyPaymentStatus,
  refreshMembershipStatuses, currentOrLatestMembership } from "@/services/membership.service";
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
// What a company is asked to pay comes from the one calculation (the ledger review, finding 1).
import { companyBillingPicture } from "@/services/company-override.service";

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

    /*
     * TWO GUARDS BEFORE A SALE, both found by the review of the fix above (its fourth pass).
     *
     * 1. RE-ASSIGNING THE PLAN A COMPANY ALREADY HOLDS IS NOT A SALE. This screen accepts the plan
     *    the company is already on, and `intent: "sell"` then re-pins it to today's version: a
     *    company on Growth v1 at 100, after a re-price to 200, was moved to 200 by one click of
     *    "assign plan" - no reason recorded, nobody deciding it. That is precisely what the owner's
     *    rule forbids, and there is already a route for doing it deliberately
     *    (PUT /plans/memberships/:membershipId/version), which demands a reason and records what it
     *    moved from.
     *
     * 2. A PLAN WITH NO RECORDED VERSION CANNOT BE SOLD. Assigning one leaves the membership
     *    unpinned, and the charge path then refuses to bill it - so the sale screen would quietly
     *    manufacture the very unchargeable company the backfill exists to cure. `PLATFORM.md`
     *    section 6 already says a draft plan cannot be assigned; this is that rule, enforced.
     */
    // The SAME reading of "the membership this company is on" that createMembershipPeriod uses: the
    // guard and the thing it guards must not disagree, and they did - a null `currentMembershipId`,
    // which a purge leaves behind, slipped past this guard and re-priced the company.
    const onNow = await currentOrLatestMembership(prisma as never, company.id);
    if (onNow?.planId === plan.id) {
      return res.status(409).json({
        success: false,
        code: "ALREADY_ON_THIS_PLAN",
        error:
          "This company is already on that plan. Re-assigning it would move what they pay to today's price, with nobody deciding it. There are two doors: to give them another period at the price they agreed, extend their membership; to change what they pay, move their plan version - that one asks for a reason and records what it moved from. Nothing was changed.",
      });
    }

    const planVersions = await prisma.subscriptionPlanVersion.count({ where: { planId: plan.id } });
    if (planVersions === 0) {
      return res.status(409).json({
        success: false,
        code: "PLAN_HAS_NO_VERSION",
        error:
          "This plan has no recorded version, so a company put on it could not be charged. Record its version 1 on the Plans screen - its current prices, unchanged - and then assign it. Nothing was changed.",
      });
    }

    const membership = await createMembershipPeriod({
      companyId: company.id,
      planId: plan.id,
      // Assigning a plan is SELLING one: this company takes the version on sale today, even if it
      // held the same plan before at an older price (the ledger review's third pass).
      intent: "sell",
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

    /*
     * WHAT A COMPANY IS ASKED TO PAY COMES FROM THE ONE CALCULATION (the ledger review, 16 November
     * 2026, finding 1 - the worst thing it found).
     *
     * This read `company.currentPlan.monthlyPrice`: the row `changePlanPricing` overwrites. So a
     * re-price moved what an existing company was asked to pay - the exact thing the owner's rule 3
     * forbids - and every override was ignored, so a company with a 50% discount was asked for the
     * full list price.
     *
     * `companyBillingPicture` is the one place that answers the question: the pinned version, plus
     * the buildings over its allowance at the PINNED per-building rate, less the discounts.
     *
     * A company with no pinned version is not charged at all. Charging today's price is the defect
     * itself, and guessing which version it joined on is worse; his own standard this morning was
     * "a system that reports a number it does not have is worse than one that reports nothing."
     */
    const picture = await companyBillingPicture(company.id);
    if (!picture.plan || picture.plan.version === null) {
      return res.status(409).json({
        success: false,
        code: "NO_PINNED_PRICE",
        error:
          "This company is not pinned to a plan version, so what it agreed to pay is not recorded anywhere. Record the plan's version 1 on the Plans screen, or run scripts/backfill-plan-versions.ts, then charge it. Nothing was charged.",
      });
    }
    /*
     * PROMO CODES ARE OFF ON THE CHARGE PATH (the owner, 16 November 2026, 17:50, ruling 3; applied
     * here 17 November after the sixth ledger verdict found they were not).
     *
     *   "Keep the mechanism, remove its arithmetic, and switch promo codes off until they are
     *    rebuilt as an override."
     *
     * This route used to apply a promo to `picture.effectiveMonthly` - a SECOND arithmetic deciding
     * what a company is asked to pay, which is the thing the pinned version exists to prevent - and
     * then `createPlatformPayment` applied the same promo AGAIN to the already-netted amount and
     * stored that as the row's discount. A 100 plan at a 50% override with a 50% promo was charged 25
     * and recorded as "25 charged, 12.50 off", which reconciles to a gross of 37.50 that never
     * existed.
     *
     * Refused rather than silently ignored: a staff member who sends a promo code must be told it did
     * not apply, or they will believe the client got it. `recordOneTimePayment` is untouched - there
     * the amount is the gross a person typed, so its discount is computed from the right base.
     */
    if (req.body?.promoCodeId) {
      return res.status(400).json({
        success: false,
        code: "PROMO_CODES_OFF",
        error:
          "Promo codes are switched off until they are rebuilt as an Override (the owner's ruling of 16 November 2026). What a company pays comes from its pinned plan version and its Overrides, and nothing else. Nothing was charged.",
      });
    }

    // ONE calculation, and now it is true without an exception: the pinned version and the Company's
    // Overrides, through `companyBillingPicture`. Nothing else may move this number.
    const amount = picture.effectiveMonthly;
    const promoCodeId: string | undefined = undefined;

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
    const paid = await completePlatformPayment({ paymentId: req.params.paymentId, companyId: req.params.id });
    if (!paid) {
      return res.status(404).json({ success: false, error: "Payment not found" });
    }
    // Paid: its WaafiPay attempt, if one is still waiting, is over, so the next request for this Company may go out.
    await prisma.platformWaafiPayTransaction.updateMany({
      where: { paymentId: paid.payment.id, status: { in: [WaafiPayTransactionStatus.PENDING, WaafiPayTransactionStatus.PROCESSING] } },
      data: { status: WaafiPayTransactionStatus.COMPLETED, responseMsg: "Marked paid", completedAt: new Date(), outcomeUnknownAt: null },
    });

    return res.status(200).json({ success: true, data: { payment: paid.payment, membership: paid.membership } });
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
