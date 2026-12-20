import { Request, Response } from "express";
import { randomBytes } from "crypto";
import {
  PlatformPaymentMethod,
  PlatformPaymentStatus,
  PlatformPaymentType,
  WaafiPayTransactionStatus,
  type Prisma,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { createPlatformPayment } from "@/services/platform-payment.service";
import { applyPromoDiscount } from "@/services/promo-code.service";
import { completePlatformPayment } from "@/services/membership.service";
import { PROCESS_FAULT_AUDIT_ACTION, PROCESS_FAULT_AUDIT_ENTITY } from "@/lib/process-fault";
import {
  initiatePlatformPurchase,
  validateWaafiReferenceId,
  isPaymentSuccessful,
  isWaafiFailureCode,
  resolveFailedWaafiStatus,
  truncateWaafiAmount,
  WaafiOutcomeUnknown,
  databaseNow,
  isWaafiStale,
  webhookAmountMatches,
  type WaafiPayResponse,
} from "@/services/waafipay.service";
import { paySubscriptionWaafiSchema } from "@/validation/global/subscription/SubscriptionValidation";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
// What a company is asked to pay comes from the one calculation (the ledger review, finding 1).
import { companyBillingPicture } from "@/services/company-override.service";

function buildPlatformReferenceId(): string {
  return `plat_${Date.now()}_${randomBytes(4).toString("hex")}`;
}

/** An answer is stored only on a transaction still waiting for one: a late or repeated one never undoes a payment. */
const storeAnswer = (referenceId: string, data: Prisma.PlatformWaafiPayTransactionUpdateManyMutationInput) =>
  prisma.platformWaafiPayTransaction.updateMany({
    where: { referenceId, status: { in: [WaafiPayTransactionStatus.PENDING, WaafiPayTransactionStatus.PROCESSING] } },
    data,
  });
const failIfPending = (paymentId: string) =>
  prisma.platformPayment.updateMany({
    where: { id: paymentId, status: PlatformPaymentStatus.PENDING },
    data: { status: PlatformPaymentStatus.FAILED },
  });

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
    if (parsed.data.promoCodeId) {
      return res.status(400).json({
        success: false,
        code: "PROMO_CODES_OFF",
        error:
          "Promo codes are switched off until they are rebuilt as an Override (the owner's ruling of 16 November 2026). What a company pays comes from its pinned plan version and its Overrides, and nothing else. Nothing was charged.",
      });
    }

    // ONE calculation. On this route it is money requested from a client's phone, so an exception to
    // that would be the worst place in the system to have one.
    const amount = picture.effectiveMonthly;
    const promoCodeId: string | undefined = undefined;

    const referenceId = buildPlatformReferenceId();
    if (!validateWaafiReferenceId(referenceId)) {
      return res.status(500).json({ success: false, error: "Invalid reference ID generated" });
    }

    /*
     * ONE ATTEMPT IN FLIGHT PER COMPANY (round 2), as for Invoices: the attempt is claimed by one write the database
     * holds to one per Company (one_platform_waafi_attempt_per_company), before WaafiPay is called. An attempt WaafiPay
     * has not answered within every limit is ended here with the platform's alarm; its payment stays pending, so
     * "mark paid" still books it once if the money was taken.
     */
    const inFlight = () =>
      prisma.platformWaafiPayTransaction.findFirst({
        where: { companyId: company.id, status: { in: [WaafiPayTransactionStatus.PENDING, WaafiPayTransactionStatus.PROCESSING] } },
      });
    const stale = await inFlight();
    if (stale && isWaafiStale(stale.createdAt, await databaseNow())) {
      const ended = await storeAnswer(stale.referenceId, { status: WaafiPayTransactionStatus.FAILED, responseMsg: "No answer from WaafiPay within every limit", completedAt: new Date() });
      if (ended.count > 0) {
        await createAuditLog({
          action: PROCESS_FAULT_AUDIT_ACTION,
          entityType: PROCESS_FAULT_AUDIT_ENTITY,
          entityId: "PLATFORM_PAYMENT_OUTCOME_UNKNOWN",
          description:
            `WaafiPay never answered ${stale.referenceId} (${stale.amount} ${stale.currency}). Its payment stays pending: ` +
            `look in WaafiPay's portal, and mark it paid if the money was taken.`,
          metadata: { referenceId: stale.referenceId, paymentId: stale.paymentId },
        });
      }
    }
    const claimed = await prisma.platformWaafiPayTransaction
      .create({ data: { referenceId, amount, phone: parsed.data.phone, companyId: company.id, status: WaafiPayTransactionStatus.PENDING } })
      .then(() => true)
      .catch((err: unknown) => {
        if ((err as { code?: unknown } | null)?.code !== "P2002") throw err;
        return false;
      });
    if (!claimed) {
      const blocking = await inFlight();
      return res.status(409).json({
        success: false,
        code: "PAYMENT_IN_PROGRESS",
        error: "A payment is already in progress for this company. Wait for WaafiPay's answer before asking again.",
        data: blocking ? { referenceId: blocking.referenceId, paymentId: blocking.paymentId, status: blocking.status } : undefined,
      });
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
    await prisma.platformWaafiPayTransaction.update({ where: { referenceId }, data: { paymentId: payment.id } });

    let waafiResponse: WaafiPayResponse;
    try {
      waafiResponse = await initiatePlatformPurchase({
        companyId: company.id,
        amount,
        phone: parsed.data.phone,
        referenceId,
        description: `Subscription: ${company.currentPlan.name}`,
      });
    } catch (error) {
      if (!(error instanceof WaafiOutcomeUnknown)) throw error;
      // Not failed: both rows stay PENDING, and WaafiPay's callback or "mark paid" decides.
      return res.status(504).json({
        success: false,
        code: "OUTCOME_UNKNOWN",
        error: "WaafiPay has not answered. The customer may still approve on their phone. Check with WaafiPay before asking again.",
        data: { paymentId: payment.id, referenceId },
      });
    }

    const responseCode = waafiResponse.responseCode ?? "";
    if (isWaafiFailureCode(responseCode)) {
      await failIfPending(payment.id);
      await storeAnswer(referenceId, {
        status: resolveFailedWaafiStatus(responseCode) as WaafiPayTransactionStatus,
        responseCode,
        responseMsg: waafiResponse.responseMsg,
        rawResponse: waafiResponse as object,
      });
      return res.status(400).json({
        success: false,
        error: waafiResponse.responseMsg || "WaafiPay payment failed",
        data: { paymentId: payment.id, referenceId },
      });
    }

    await storeAnswer(referenceId, {
      status: WaafiPayTransactionStatus.PROCESSING,
      responseCode,
      responseMsg: waafiResponse.responseMsg,
      waafiRequestId: waafiResponse.params?.requestId,
      rawResponse: waafiResponse as object,
    });
    // Round 2: WaafiPay approved this request, so it is paid now, by the one rule the callback uses (once only).
    if (isPaymentSuccessful(waafiResponse)) {
      await finalizePlatformWaafiPayment({ referenceId, waafiResponse, answerToOurRequest: true });
    }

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
  /** WaafiPay's answer to the purchase request itself: it approves the amount that request asked for, if it names none. */
  answerToOurRequest?: boolean;
}) {
  const tx = await prisma.platformWaafiPayTransaction.findUnique({
    where: { referenceId: input.referenceId },
    include: { payment: true },
  });

  if (!tx?.payment) return null;

  const response = input.waafiResponse as WaafiPayResponse;
  const responseCode = response.responseCode ?? "";
  const answer = { responseCode, responseMsg: response.responseMsg, rawResponse: response as object };

  // Paid by the Company callback's rule: an approved state, and the amount and currency that were asked for.
  if (isPaymentSuccessful(response)) {
    const reported = {
      amount: response.params?.txAmount ?? response.params?.amount ?? response.amount,
      currency: response.params?.currency ?? response.currency,
    };
    const asked = { amount: truncateWaafiAmount(tx.amount), currency: tx.currency };
    const unnamed = reported.amount == null && reported.currency == null;
    if (!(input.answerToOurRequest && unnamed) && !webhookAmountMatches(asked, reported)) {
      await storeAnswer(tx.referenceId, answer);
      await createAuditLog({
        action: PROCESS_FAULT_AUDIT_ACTION,
        entityType: PROCESS_FAULT_AUDIT_ENTITY,
        entityId: "PLATFORM_PAYMENT_AMOUNT_MISMATCH",
        description:
          `WaafiPay approved ${String(reported.amount)} ${String(reported.currency ?? "")} for ${tx.referenceId}, which asked for ` +
          `${asked.amount} ${asked.currency}. Not marked paid. Check with WaafiPay what was taken.`,
        metadata: { referenceId: tx.referenceId, paymentId: tx.payment.id },
      });
      return { payment: tx.payment, membership: null };
    }

    const paid = await completePlatformPayment({ paymentId: tx.payment.id, referenceId: tx.referenceId });
    await prisma.platformWaafiPayTransaction.updateMany({
      where: { id: tx.id, status: { not: WaafiPayTransactionStatus.COMPLETED } },
      data: { ...answer, status: WaafiPayTransactionStatus.COMPLETED, completedAt: new Date() },
    });
    if (paid?.paidNow) {
      await createAuditLog({
        action: "SUBSCRIPTION_PAYMENT_COMPLETED",
        entityType: "PlatformPayment",
        entityId: tx.payment.id,
        companyId: tx.companyId,
        description: `WaafiPay subscription payment completed (${input.referenceId})`,
        metadata: { membershipId: paid.membership?.id },
      });
    }
    return { payment: tx.payment, membership: paid?.membership ?? null };
  }

  if (isWaafiFailureCode(responseCode)) {
    await storeAnswer(tx.referenceId, { ...answer, status: resolveFailedWaafiStatus(responseCode) as WaafiPayTransactionStatus });
    await failIfPending(tx.payment.id);
  } else {
    await storeAnswer(tx.referenceId, answer);
  }
  return { payment: tx.payment, membership: null };
}
