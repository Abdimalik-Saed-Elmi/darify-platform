import { Request, Response } from "express";
import { randomBytes } from "crypto";
import {
  PlatformPaymentMethod,
  PlatformPaymentStatus,
  PlatformPaymentType,
  WaafiPayTransactionStatus,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { createPlatformPayment, markPaymentPaid } from "@/services/platform-payment.service";
import { applyPromoDiscount } from "@/services/promo-code.service";
import { handleSubscriptionPaymentCompleted } from "@/services/membership.service";
import {
  initiatePlatformPurchase,
  validateWaafiReferenceId,
  isWaafiFailureCode,
  resolveFailedWaafiStatus,
  normalizeWaafiPaymentState,
  extractWaafiPaymentState,
  type WaafiPayResponse,
} from "@/services/waafipay.service";
import { paySubscriptionWaafiSchema } from "@/validation/global/subscription/SubscriptionValidation";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
// What a company is asked to pay comes from the one calculation (the ledger review, finding 1).
import { companyBillingPicture } from "@/services/company-override.service";

function buildPlatformReferenceId(): string {
  return `plat_${Date.now()}_${randomBytes(4).toString("hex")}`;
}

export const paySubscriptionWaafi = async (req: Request, res: Response) => {
  try {
    const parsed = paySubscriptionWaafiSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }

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
    let amount = picture.effectiveMonthly;
    let promoCodeId: string | undefined;
    if (parsed.data.promoCodeId) {
      const preview = await applyPromoDiscount({
        promoCodeId: parsed.data.promoCodeId,
        companyId: company.id,
        amount,
      });
      amount = preview.finalAmount;
      promoCodeId = preview.promoCodeId;
    }

    const referenceId = buildPlatformReferenceId();
    if (!validateWaafiReferenceId(referenceId)) {
      return res.status(500).json({ success: false, error: "Invalid reference ID generated" });
    }

    const payment = await createPlatformPayment({
      companyId: company.id,
      type: PlatformPaymentType.SUBSCRIPTION,
      amount,
      promoCodeId,
      method: PlatformPaymentMethod.WAAFIPAY,
      referenceId,
      status: PlatformPaymentStatus.PENDING,
    });

    await prisma.platformWaafiPayTransaction.create({
      data: {
        referenceId,
        amount,
        phone: parsed.data.phone,
        companyId: company.id,
        paymentId: payment.id,
        status: WaafiPayTransactionStatus.PENDING,
      },
    });

    const waafiResponse = await initiatePlatformPurchase({
      companyId: company.id,
      amount,
      phone: parsed.data.phone,
      referenceId,
      description: `Subscription: ${company.currentPlan.name}`,
    });

    const responseCode = waafiResponse.responseCode ?? "";
    if (isWaafiFailureCode(responseCode)) {
      await prisma.platformPayment.update({
        where: { id: payment.id },
        data: { status: PlatformPaymentStatus.FAILED },
      });
      await prisma.platformWaafiPayTransaction.update({
        where: { referenceId },
        data: {
          status: resolveFailedWaafiStatus(responseCode) as WaafiPayTransactionStatus,
          responseCode,
          responseMsg: waafiResponse.responseMsg,
          rawResponse: waafiResponse as object,
        },
      });
      return res.status(400).json({
        success: false,
        error: waafiResponse.responseMsg || "WaafiPay payment failed",
        data: { paymentId: payment.id, referenceId },
      });
    }

    await prisma.platformWaafiPayTransaction.update({
      where: { referenceId },
      data: {
        status: WaafiPayTransactionStatus.PROCESSING,
        responseCode,
        responseMsg: waafiResponse.responseMsg,
        waafiRequestId: waafiResponse.params?.requestId,
        rawResponse: waafiResponse as object,
      },
    });

    return res.status(200).json({
      success: true,
      data: {
        paymentId: payment.id,
        referenceId,
        waafiResponse,
      },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to initiate WaafiPay payment";
    return res.status(400).json({ success: false, error: msg });
  }
};

export async function finalizePlatformWaafiPayment(input: {
  referenceId: string;
  waafiResponse: WaafiPayResponse | Record<string, unknown>;
}) {
  const tx = await prisma.platformWaafiPayTransaction.findUnique({
    where: { referenceId: input.referenceId },
    include: { payment: true },
  });

  if (!tx?.payment) return null;

  const state = extractWaafiPaymentState(input.waafiResponse);
  const normalized = normalizeWaafiPaymentState(state);
  const responseCode =
    (input.waafiResponse as WaafiPayResponse).responseCode ?? "";

  let nextStatus = tx.status;
  if (
    normalized === "APPROVED" ||
    responseCode === "2001" ||
    normalized === "COMPLETED"
  ) {
    nextStatus = WaafiPayTransactionStatus.COMPLETED;
  } else if (isWaafiFailureCode(responseCode)) {
    nextStatus = resolveFailedWaafiStatus(responseCode) as WaafiPayTransactionStatus;
  }

  await prisma.platformWaafiPayTransaction.update({
    where: { id: tx.id },
    data: {
      status: nextStatus,
      responseCode,
      responseMsg: (input.waafiResponse as WaafiPayResponse).responseMsg,
      rawResponse: input.waafiResponse as object,
      completedAt: nextStatus === WaafiPayTransactionStatus.COMPLETED ? new Date() : undefined,
    },
  });

  if (nextStatus === WaafiPayTransactionStatus.COMPLETED) {
    await markPaymentPaid(tx.payment.id, input.referenceId);
    const membership = await handleSubscriptionPaymentCompleted(tx.payment.id);

    await createAuditLog({
      action: "SUBSCRIPTION_PAYMENT_COMPLETED",
      entityType: "PlatformPayment",
      entityId: tx.payment.id,
      companyId: tx.companyId,
      description: `WaafiPay subscription payment completed (${input.referenceId})`,
      metadata: { membershipId: membership?.id },
    });

    return { payment: tx.payment, membership };
  }

  if (
    nextStatus === WaafiPayTransactionStatus.FAILED ||
    nextStatus === WaafiPayTransactionStatus.CANCELLED
  ) {
    await prisma.platformPayment.update({
      where: { id: tx.payment.id },
      data: { status: PlatformPaymentStatus.FAILED },
    });
  }

  return { payment: tx.payment, membership: null };
}
