import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { PromoCodeError } from "@/services/promo-code.service";
import { applyPromoSchema, createPromoCodeSchema, updatePromoCodeSchema } from "@/validation/global/subscription/SubscriptionValidation";
import { PERCENTAGE_TOO_LARGE, PROMO_CODE_CATALOGUE, percentageTooLarge, type PromoCodeCatalogue } from "../application/catalogue";
import { PROMO_CODE_APPLY_ROUTE, PROMO_CODE_BY_ID_ROUTE, PROMO_CODE_USAGES_ROUTE, PROMO_CODES_ROUTE } from "./catalogue.routes";

/**
 * THE PROMO CODES ON NESTJS (#204, P3 M25), on the global mount: platform staff only. Each handler answers what its
 * Express handler answered (PromoCodesController.ts at the pinned ref):
 *
 *   the request schema refuses          -> 400 { success:false, error: <zod fieldErrors> }
 *   a write throws, whatever it is      -> 400 { success:false, error: <its message> }
 *   the preview refuses                 -> 400 { success:false, error, code }   (PromoCodeError)
 *   a read throws                       -> 500 { success:false, error: <the handler's words> }
 *
 * and ONE answer the owner ruled differently (ruling 6, batch 2, 17 Dec): a code that would be a percentage over 100 -
 * created so, or edited into one (its new value on its stored type, or its new type on its stored value) ->
 * 400 { success:false, error: "A percentage discount cannot be more than 100" }, nothing written. MongoDB stored it;
 * PostgreSQL's promo_code_discount_value_agrees_with_discount_type refuses it.
 */
@Controller()
export class PromoCodesController {
  constructor(@Inject(PROMO_CODE_CATALOGUE) private readonly promos: PromoCodeCatalogue) {}

  @Get(PROMO_CODES_ROUTE)
  async list(@Res() res: Response): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await this.promos.list() });
    } catch (error) {
      console.error("getPromoCodes", error);
      res.status(500).json({ success: false, error: "Failed to list promo codes" });
    }
  }

  @Post(PROMO_CODES_ROUTE)
  async create(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const parsed = createPromoCodeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      if (percentageTooLarge(parsed.data.discountType, parsed.data.discountValue)) {
        res.status(400).json({ success: false, error: PERCENTAGE_TOO_LARGE });
        return;
      }
      res.status(201).json({ success: true, data: await this.promos.create(parsed.data) });
    } catch (error) {
      res.status(400).json({ success: false, error: error instanceof Error ? error.message : "Failed to create promo code" });
    }
  }

  @Put(PROMO_CODE_BY_ID_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const parsed = updatePromoCodeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const { discountType, discountValue } = parsed.data;
      // Only an edit that could make a percentage over 100 reads the stored code; any other is written as before.
      const couldOverflow = (discountValue !== undefined && discountValue > 100) || (discountType === "PERCENTAGE" && discountValue === undefined);
      if (couldOverflow) {
        const stored = discountType !== undefined && discountValue !== undefined ? null : await this.promos.find(req.params.id);
        if (percentageTooLarge(discountType ?? stored?.discountType, discountValue ?? stored?.discountValue)) {
          res.status(400).json({ success: false, error: PERCENTAGE_TOO_LARGE });
          return;
        }
      }
      res.status(200).json({ success: true, data: await this.promos.update(req.params.id, parsed.data) });
    } catch (error) {
      res.status(400).json({ success: false, error: error instanceof Error ? error.message : "Failed to update promo code" });
    }
  }

  @Delete(PROMO_CODE_BY_ID_ROUTE)
  async remove(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await this.promos.deactivate(req.params.id) });
    } catch (error) {
      res.status(400).json({ success: false, error: error instanceof Error ? error.message : "Failed to deactivate promo code" });
    }
  }

  @Post(PROMO_CODE_APPLY_ROUTE)
  async preview(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const parsed = applyPromoSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const data = await this.promos.preview({ promoCodeId: req.params.id, companyId: parsed.data.companyId, amount: parsed.data.amount });
      res.status(200).json({ success: true, data });
    } catch (error) {
      if (error instanceof PromoCodeError) {
        res.status(400).json({ success: false, error: error.message, code: error.code });
        return;
      }
      res.status(400).json({ success: false, error: error instanceof Error ? error.message : "Failed to apply promo code" });
    }
  }

  @Get(PROMO_CODE_USAGES_ROUTE)
  async usages(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await this.promos.usages(req.params.id) });
    } catch (error) {
      console.error("getPromoCodeUsageHistory", error);
      res.status(500).json({ success: false, error: "Failed to fetch usage history" });
    }
  }
}
