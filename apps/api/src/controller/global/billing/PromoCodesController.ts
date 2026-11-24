import { Request, Response } from "express";
import {
  applyPromoDiscount,
  createPromoCode,
  deactivatePromoCode,
  getPromoCodeUsages,
  listPromoCodes,
  PromoCodeError,
  updatePromoCode,
} from "@/services/promo-code.service";
import {
  applyPromoSchema,
  createPromoCodeSchema,
  updatePromoCodeSchema,
} from "@/validation/global/subscription/SubscriptionValidation";

export const getPromoCodes = async (_req: Request, res: Response) => {
  try {
    const data = await listPromoCodes();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error("getPromoCodes", error);
    return res.status(500).json({ success: false, error: "Failed to list promo codes" });
  }
};

export const postPromoCode = async (req: Request, res: Response) => {
  try {
    const parsed = createPromoCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const promo = await createPromoCode(parsed.data);
    return res.status(201).json({ success: true, data: promo });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to create promo code";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const putPromoCode = async (req: Request, res: Response) => {
  try {
    const parsed = updatePromoCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const promo = await updatePromoCode(req.params.id, parsed.data);
    return res.status(200).json({ success: true, data: promo });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to update promo code";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const deletePromoCode = async (req: Request, res: Response) => {
  try {
    const promo = await deactivatePromoCode(req.params.id);
    return res.status(200).json({ success: true, data: promo });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to deactivate promo code";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const applyPromoCodePreview = async (req: Request, res: Response) => {
  try {
    const parsed = applyPromoSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const preview = await applyPromoDiscount({
      promoCodeId: req.params.id,
      companyId: parsed.data.companyId,
      amount: parsed.data.amount,
    });
    return res.status(200).json({ success: true, data: preview });
  } catch (error) {
    if (error instanceof PromoCodeError) {
      return res.status(400).json({ success: false, error: error.message, code: error.code });
    }
    const msg = error instanceof Error ? error.message : "Failed to apply promo code";
    return res.status(400).json({ success: false, error: msg });
  }
};

export const getPromoCodeUsageHistory = async (req: Request, res: Response) => {
  try {
    const usages = await getPromoCodeUsages(req.params.id);
    return res.status(200).json({ success: true, data: usages });
  } catch (error) {
    console.error("getPromoCodeUsageHistory", error);
    return res.status(500).json({ success: false, error: "Failed to fetch usage history" });
  }
};
