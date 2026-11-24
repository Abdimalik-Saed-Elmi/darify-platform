import { PromoDiscountType, PromoScope } from "@prisma/client";
import prisma from "@/lib/prisma";

export class PromoCodeError extends Error {
  code: string;
  constructor(message: string, code = "PROMO_INVALID") {
    super(message);
    this.code = code;
  }
}

export async function validatePromoForCompany(input: {
  promoCodeId?: string;
  code?: string;
  companyId: string;
}) {
  const promo = input.promoCodeId
    ? await prisma.promoCode.findUnique({ where: { id: input.promoCodeId } })
    : input.code
      ? await prisma.promoCode.findUnique({
          where: { code: input.code.toUpperCase() },
        })
      : null;

  if (!promo || promo.isDeleted || !promo.isActive) {
    throw new PromoCodeError("Promo code not found or inactive");
  }

  if (promo.expiresAt && promo.expiresAt < new Date()) {
    throw new PromoCodeError("Promo code has expired", "PROMO_EXPIRED");
  }

  if (
    promo.scope === PromoScope.COMPANY_LIST &&
    !promo.companyIds.includes(input.companyId)
  ) {
    throw new PromoCodeError(
      "Promo code is not valid for this company",
      "PROMO_SCOPE",
    );
  }

  if (promo.maxRedemptions != null) {
    const usageCount = await prisma.promoCodeUsage.count({
      where: { promoCodeId: promo.id },
    });
    if (usageCount >= promo.maxRedemptions) {
      throw new PromoCodeError(
        "Promo code redemption limit reached",
        "PROMO_MAX_REDEEMED",
      );
    }
  }

  const priorUse = await prisma.promoCodeUsage.findFirst({
    where: { promoCodeId: promo.id, companyId: input.companyId },
  });
  if (priorUse) {
    throw new PromoCodeError(
      "Promo code already used for this company",
      "PROMO_ALREADY_USED",
    );
  }

  return promo;
}

export function calculateDiscount(
  amount: number,
  discountType: PromoDiscountType,
  discountValue: number,
): number {
  if (amount <= 0) return 0;

  if (discountType === PromoDiscountType.PERCENTAGE) {
    const pct = Math.min(Math.max(discountValue, 0), 100);
    return Math.round((amount * pct) / 100 * 100) / 100;
  }

  return Math.min(Math.max(discountValue, 0), amount);
}

export async function applyPromoDiscount(input: {
  promoCodeId?: string;
  code?: string;
  companyId: string;
  amount: number;
}) {
  const promo = await validatePromoForCompany(input);
  const discountApplied = calculateDiscount(
    input.amount,
    promo.discountType,
    promo.discountValue,
  );

  return {
    promoCodeId: promo.id,
    code: promo.code,
    discountApplied,
    finalAmount: Math.max(0, input.amount - discountApplied),
  };
}

export async function listPromoCodes() {
  return prisma.promoCode.findMany({
    where: { isDeleted: false },
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { usages: true, payments: true } },
    },
  });
}

export async function createPromoCode(input: {
  code: string;
  discountType: PromoDiscountType;
  discountValue: number;
  scope?: PromoScope;
  companyIds?: string[];
  maxRedemptions?: number | null;
  expiresAt?: Date | null;
}) {
  const code = input.code.trim().toUpperCase();
  const existing = await prisma.promoCode.findUnique({ where: { code } });
  if (existing && !existing.isDeleted) {
    throw new Error("Promo code already exists");
  }

  return prisma.promoCode.create({
    data: {
      code,
      discountType: input.discountType,
      discountValue: input.discountValue,
      scope: input.scope ?? PromoScope.ALL,
      companyIds: input.companyIds ?? [],
      maxRedemptions: input.maxRedemptions ?? null,
      expiresAt: input.expiresAt ?? null,
      isActive: true,
    },
  });
}

export async function updatePromoCode(
  id: string,
  input: Partial<{
    discountType: PromoDiscountType;
    discountValue: number;
    scope: PromoScope;
    companyIds: string[];
    maxRedemptions: number | null;
    expiresAt: Date | null;
    isActive: boolean;
  }>,
) {
  return prisma.promoCode.update({ where: { id }, data: input });
}

export async function deactivatePromoCode(id: string) {
  return prisma.promoCode.update({
    where: { id },
    data: { isActive: false, isDeleted: true },
  });
}

export async function getPromoCodeUsages(promoCodeId: string) {
  return prisma.promoCodeUsage.findMany({
    where: { promoCodeId },
    orderBy: { usedAt: "desc" },
    include: {
      company: { select: { id: true, name: true } },
      payment: {
        select: { id: true, amount: true, status: true, type: true },
      },
    },
  });
}
