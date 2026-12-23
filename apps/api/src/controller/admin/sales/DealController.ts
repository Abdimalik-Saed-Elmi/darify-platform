import { Request as ExpressRequest, Response } from "express";
import logger from "@/utils/logger";
import { AppError } from "@/utils/errors";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import {
  attachSignedPaper,
  close,
  correctDeposit,
  DealStateChanged,
  fallThrough,
  forfeit,
  getDeal,
  listDeals,
  openOffer,
  reserve,
  startClosing,
  withdraw,
} from "@/business/sales/deal.service";
import { DealRuleError, IllegalDealTransition } from "@/business/sales/deal-rules";
// ----- brief 9 SA -----
import { salesRecordScope } from "@/business/sales/record-scope";
import { AccessRefused, accessRefusalBody } from "@/platform/access/access-refusal"; // brief 9 integration: layer 4
// ----- end brief 9 SA -----

/**
 * Sales Deals (brief 8 G): /admin/sales/deals. Behind the sales module switch (routes). Every
 * change is a named transition; the body carries its date (`occurredAt`, default now) and a `note`,
 * and the signed-in user is recorded as who made it.
 */
interface Request extends ExpressRequest {
  user?: { id: string; email: string; role: string; companyId?: string; name?: string; buildingIds?: string[] };
}

function respondError(res: Response, error: unknown, what: string) {
  if (error instanceof IllegalDealTransition || error instanceof DealStateChanged) {
    return res.status(409).json({ success: false, error: error.message });
  }
  if (error instanceof DealRuleError) return res.status(400).json({ success: false, error: error.message });
  const money = cashAndBankRuleMessage(error);
  if (money) return res.status(400).json({ success: false, error: money });
  // brief 9 integration: layer 4 is SW's refusal (RECORD_NOT_IN_SCOPE, 404), answered in SW's one shape.
  if (error instanceof AccessRefused) return res.status(error.statusCode).json(accessRefusalBody(error));
  // brief 9 SA: a refusal with a stable code (layer 4, a double-sale hold) carries it.
  if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, error: error.message, ...((error as { code?: unknown }).code ? { code: (error as { code?: unknown }).code } : {}) });
  logger.error(`Error ${what}:`, error);
  return res.status(500).json({ success: false, error: `Failed to ${what}` });
}

const attribution = (req: Request, companyId: string) => ({
  companyId,
  byUserId: req.user?.id ?? null,
  occurredAt: (req.body?.occurredAt as string | undefined) ?? null,
  note: typeof req.body?.note === "string" ? req.body.note : null,
  // brief 9 SA: layer 4, the caller's record scope.
  scope: salesRecordScope(req.user, companyId),
});

/** GET /sales/deals?state=&listingId=&unitId= */
export const listSalesDeals = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await listDeals({ companyId, state: req.query.state, listingId: req.query.listingId, unitId: req.query.unitId });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "list deals");
  }
};

/** GET /sales/deals/:dealId (with its events and signed papers) */
export const getSalesDeal = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await getDeal({ companyId, dealId: req.params.dealId, scope: salesRecordScope(req.user, companyId) });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "load the deal");
  }
};

/** POST /sales/deals  { listingId, buyerPersonId, sellerPersonId?, offerPriceMinor, occurredAt?, note? } */
export const createSalesOffer = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const b = req.body ?? {};
    const data = await openOffer({
      ...attribution(req, companyId),
      listingId: b.listingId,
      buyerPersonId: b.buyerPersonId,
      sellerPersonId: b.sellerPersonId,
      offerPriceMinor: b.offerPriceMinor,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "record the offer");
  }
};

/** POST /sales/deals/:dealId/reserve  { depositMinor, moneyAccountId, paymentMethodId?, agreedPriceMinor? } */
export const reserveSalesDeal = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const b = req.body ?? {};
    const data = await reserve({
      ...attribution(req, companyId),
      dealId: req.params.dealId,
      depositMinor: b.depositMinor,
      moneyAccountId: b.moneyAccountId,
      paymentMethodId: b.paymentMethodId,
      agreedPriceMinor: b.agreedPriceMinor,
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "reserve the deal");
  }
};

/** POST /sales/deals/:dealId/withdraw  { refundAccountId? } */
export const withdrawSalesDeal = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await withdraw({ ...attribution(req, companyId), dealId: req.params.dealId, refundAccountId: req.body?.refundAccountId });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "withdraw the deal");
  }
};

/** POST /sales/deals/:dealId/fall-through  { refundAccountId? } */
export const fallThroughSalesDeal = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await fallThrough({ ...attribution(req, companyId), dealId: req.params.dealId, refundAccountId: req.body?.refundAccountId });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "record the deal as fallen through");
  }
};

/** POST /sales/deals/:dealId/forfeit */
export const forfeitSalesDeal = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await forfeit({ ...attribution(req, companyId), dealId: req.params.dealId });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "forfeit the deposit");
  }
};

/** POST /sales/deals/:dealId/start-closing */
export const startClosingSalesDeal = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await startClosing({ ...attribution(req, companyId), dealId: req.params.dealId });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "start closing");
  }
};

/** POST /sales/deals/:dealId/close: 200 when closed; 409 with the hold record when a double sale blocks it. */
export const closeSalesDeal = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const result = await close({ ...attribution(req, companyId), dealId: req.params.dealId });
    if (!result.closed) {
      return res.status(409).json({ success: false, error: result.reason, data: { deal: result.deal, hold: result.hold } });
    }
    return res.status(200).json({ success: true, data: result.deal });
  } catch (error) {
    return respondError(res, error, "close the deal");
  }
};

/** POST /sales/deals/:dealId/documents  multipart: file, kind, name? */
export const attachSalesDealPaper = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    if (!req.user?.id) return res.status(401).json({ success: false, error: "Authenticated user is required to upload documents" });
    if (!req.file) return res.status(400).json({ success: false, error: "Attach the signed paper as `file`" });
    const data = await attachSignedPaper({
      companyId,
      dealId: req.params.dealId,
      kind: req.body?.kind,
      name: req.body?.name ?? null,
      file: req.file,
      uploadedById: req.user.id,
      scope: salesRecordScope(req.user, companyId),
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "attach the signed paper");
  }
};

// ----- brief 9 SA (Brief 9 B: G's deposit correction) -----
/**
 * POST /sales/deals/:dealId/deposit-correction  { depositMinor, note, occurredAt?, acknowledgeShortfall? }
 * The held deposit's recorded amount corrected, attributed to the signed-in user, dated and with
 * its reason. Refused once the deal is closed, and while a double-sale hold blocks it. A correction
 * down that the Account cannot cover is refused unless `acknowledgeShortfall` is true (brief 11
 * S11, R7-SA-4): then it is recorded on the event and an alarm row says the Account is short.
 */
export const correctSalesDealDeposit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    if (!req.user?.id) return res.status(401).json({ success: false, error: "A deposit correction must be made by a signed-in user" });
    const data = await correctDeposit({ ...attribution(req, companyId), dealId: req.params.dealId, depositMinor: req.body?.depositMinor, acknowledgeShortfall: req.body?.acknowledgeShortfall === true });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "correct the deposit");
  }
};
// ----- end brief 9 SA -----
