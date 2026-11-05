import { Response } from "express";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import { JournalRuleError } from "@/services/books/journal-rules";
import { bulkUtilityBillRuleMessage } from "@/services/utility/bulk-utility-bill-rules";
import {
  cancelBulkUtilityBill,
  cancelBulkUtilityBillPayment,
  createBulkUtilityBill,
  getBulkUtilityBill,
  getBulkUtilityBillContext,
  listBulkUtilityBills,
  recordBulkUtilityBillPayment,
} from "@/services/utility/bulk-utility-bill.service";

/**
 * Bulk Utility Bills (in-house Utility Providers only): admins enter what the
 * Supplier billed for a Building and period, then pay it from Cash & Bank.
 */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" → that UTC day at `hour`; ISO datetimes kept; blank → undefined. */
function parseDay(raw: unknown, hour = 0): Date | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const s = String(raw).trim();
  const m = DATE_ONLY.exec(s);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour));
  return new Date(s);
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function fail(res: Response, error: unknown, what: string) {
  const rule = bulkUtilityBillRuleMessage(error);
  if (rule) return res.status(rule.status).json({ success: false, error: rule.message });
  const cash = cashAndBankRuleMessage(error);
  if (cash) return res.status(400).json({ success: false, error: cash });
  if (error instanceof JournalRuleError) return res.status(400).json({ success: false, error: error.message });
  if ((error as { code?: string })?.code === "P2002") {
    return res
      .status(400)
      .json({ success: false, error: "This Building already has a bill from this Utility Provider for that period" });
  }
  logger.error(`Bulk Utility Bills: ${what}`, error);
  return res.status(500).json({ success: false, error: `Failed to ${what}` });
}

/** GET /admin/bulk-utility-bills/context — in-house providers + Buildings (also drives the sidebar). */
export const getContext = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    return res.status(200).json({ success: true, data: await getBulkUtilityBillContext(companyId) });
  } catch (error) {
    return fail(res, error, "load Bulk Utility Bill settings");
  }
};

/** GET /admin/bulk-utility-bills?buildingId&utilityCompanyId&status&fromMonth&toMonth&search */
export const listBills = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await listBulkUtilityBills(companyId, {
      buildingId: str(req.query.buildingId),
      utilityCompanyId: str(req.query.utilityCompanyId),
      status: str(req.query.status),
      fromMonth: str(req.query.fromMonth),
      toMonth: str(req.query.toMonth),
      search: str(req.query.search),
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "load Bulk Utility Bills");
  }
};

/** GET /admin/bulk-utility-bills/:billId */
export const getBill = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    return res.status(200).json({ success: true, data: await getBulkUtilityBill(companyId, req.params.billId) });
  } catch (error) {
    return fail(res, error, "load the Bulk Utility Bill");
  }
};

/**
 * POST /admin/bulk-utility-bills
 * { utilityCompanyId, buildingId, periodStart, periodEnd, billDate?, dueDate?, usage?, totalAmount?, supplierId?, reference?, notes? }
 */
export const createBill = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const body = req.body ?? {};
    const utilityCompanyId = str(body.utilityCompanyId);
    const buildingId = str(body.buildingId);
    if (!utilityCompanyId) return res.status(400).json({ success: false, error: "Choose the Utility Provider" });
    if (!buildingId) return res.status(400).json({ success: false, error: "Choose the Building" });
    const bill = await createBulkUtilityBill({
      companyId,
      utilityCompanyId,
      buildingId,
      bill: {
        periodStart: parseDay(body.periodStart) as Date,
        periodEnd: parseDay(body.periodEnd) as Date,
        billDate: parseDay(body.billDate, 12) ?? null,
        dueDate: parseDay(body.dueDate, 12) ?? null,
        usage: body.usage,
        totalAmount: body.totalAmount,
        supplierId: str(body.supplierId) ?? null,
        reference: str(body.reference) ?? null,
        notes: str(body.notes) ?? null,
      },
      createdById: req.user?.id,
    });
    return res.status(201).json({ success: true, data: bill, message: "Bulk Utility Bill saved" });
  } catch (error) {
    return fail(res, error, "save the Bulk Utility Bill");
  }
};

/** POST /admin/bulk-utility-bills/:billId/payments { amount, accountId, paymentMethodId?, paidAt?, reference?, notes? } */
export const payBill = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const body = req.body ?? {};
    const payment = await recordBulkUtilityBillPayment({
      companyId,
      billId: req.params.billId,
      amount: body.amount,
      accountId: str(body.accountId) ?? null,
      paymentMethodId: str(body.paymentMethodId) ?? null,
      paidAt: parseDay(body.paidAt, 12) ?? null,
      reference: str(body.reference) ?? null,
      notes: str(body.notes) ?? null,
      recordedById: req.user?.id,
    });
    return res.status(201).json({ success: true, data: payment, message: "Payment recorded" });
  } catch (error) {
    return fail(res, error, "record the payment");
  }
};

/** POST /admin/bulk-utility-bills/:billId/cancel { reason } — only with no active payments. */
export const cancelBill = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const bill = await cancelBulkUtilityBill({
      companyId,
      billId: req.params.billId,
      reason: String(req.body?.reason ?? ""),
      userId: req.user?.id,
    });
    return res.status(200).json({ success: true, data: bill, message: "Bulk Utility Bill cancelled" });
  } catch (error) {
    return fail(res, error, "cancel the Bulk Utility Bill");
  }
};

/** POST /admin/bulk-utility-bills/payments/:paymentId/cancel { reason } */
export const cancelPayment = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const payment = await cancelBulkUtilityBillPayment({
      companyId,
      paymentId: req.params.paymentId,
      reason: String(req.body?.reason ?? ""),
      userId: req.user?.id,
    });
    return res.status(200).json({ success: true, data: payment, message: "Payment cancelled" });
  } catch (error) {
    return fail(res, error, "cancel the payment");
  }
};
