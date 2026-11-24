import { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import type { AuthRequest } from "@/types/authTypes";
import { JournalRuleError } from "@/services/books/journal-rules";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import { supplierRuleMessage } from "@/services/supplier/supplier-rules";
import {
  cancelSupplierBill,
  cancelSupplierPayment,
  createSupplierBill,
  getSupplierProfile,
  listSupplierAccounts,
  recordSupplierPayment,
  recordSupplierPayout,
} from "@/services/supplier/supplier-bill.service";

/** Supplier accounts (admin): what is owed to each Supplier, its bills and payments. */

const ruleMessage = (err: unknown): string | null =>
  supplierRuleMessage(err) ?? (err instanceof JournalRuleError ? err.message : cashAndBankRuleMessage(err));

function handle(
  name: string,
  work: (req: Request, companyId: string) => Promise<{ status?: number; data: unknown; message?: string }>,
) {
  return async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const out = await work(req, companyId);
      return res
        .status(out.status ?? 200)
        .json({ success: true, data: out.data, ...(out.message ? { message: out.message } : {}) });
    } catch (error) {
      const message = ruleMessage(error);
      if (message) {
        return res.status(/not found/i.test(message) ? 404 : 400).json({ success: false, error: message });
      }
      logger.error(`Supplier accounts: ${name} failed:`, error);
      return res.status(500).json({ success: false, error: `Failed to ${name}` });
    }
  };
}

const userId = (req: Request) => (req as AuthRequest).user?.id ?? null;
const parseDate = (v: unknown): Date | null => {
  if (typeof v !== "string" || !v.trim()) return null;
  const raw = v.trim();
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00.000Z` : raw);
};
const str = (v: unknown) => (typeof v === "string" ? v : null);

/** GET /supplier-accounts?includeInactive=true */
export const getSupplierAccounts = handle("load Suppliers", async (req, companyId) => ({
  data: await listSupplierAccounts(companyId, {
    includeInactive: req.query.includeInactive === "true" || req.query.includeInactive === "1",
  }),
}));

/** GET /supplier-accounts/:supplierId */
export const getSupplierAccount = handle("load the Supplier", async (req, companyId) => ({
  data: await getSupplierProfile(companyId, req.params.supplierId),
}));

/** POST /supplier-accounts/:supplierId/bills { description, amount, categoryId, billDate?, dueDate?, reference?, buildingId?, unitId?, notes? } */
export const postSupplierBill = handle("add the Supplier Bill", async (req, companyId) => ({
  status: 201,
  data: await createSupplierBill({ companyId, supplierId: req.params.supplierId, bill: req.body ?? {}, createdById: userId(req) }),
  message: "Supplier Bill added",
}));

/** POST /supplier-accounts/bills/:billId/payments { amount, accountId, paymentMethodId?, paidAt?, reference?, notes? } */
export const postSupplierPayment = handle("record the payment", async (req, companyId) => ({
  status: 201,
  data: await recordSupplierPayment({
    companyId,
    billId: req.params.billId,
    amount: req.body?.amount,
    accountId: str(req.body?.accountId),
    paymentMethodId: str(req.body?.paymentMethodId),
    paidAt: parseDate(req.body?.paidAt),
    reference: str(req.body?.reference),
    notes: str(req.body?.notes),
    recordedById: userId(req),
  }),
  message: "Payment recorded",
}));

/** POST /supplier-accounts/:supplierId/payouts { amount, accountId, paymentMethodId?, paidAt?, reference?, notes? } */
export const postSupplierPayout = handle("pay the Supplier", async (req, companyId) => ({
  status: 201,
  data: await recordSupplierPayout({
    companyId,
    supplierId: req.params.supplierId,
    amount: req.body?.amount,
    accountId: str(req.body?.accountId),
    paymentMethodId: str(req.body?.paymentMethodId),
    paidAt: parseDate(req.body?.paidAt),
    reference: str(req.body?.reference),
    notes: str(req.body?.notes),
    recordedById: userId(req),
  }),
  message: "Supplier paid",
}));

/** POST /supplier-accounts/bills/:billId/cancel { reason } */
export const postCancelSupplierBill = handle("cancel the Supplier Bill", async (req, companyId) => ({
  data: await cancelSupplierBill({ companyId, billId: req.params.billId, reason: String(req.body?.reason ?? ""), userId: userId(req) }),
  message: "Supplier Bill cancelled",
}));

/** POST /supplier-accounts/payments/:paymentId/cancel { reason } */
export const postCancelSupplierPayment = handle("cancel the payment", async (req, companyId) => ({
  data: await cancelSupplierPayment({
    companyId,
    paymentId: req.params.paymentId,
    reason: String(req.body?.reason ?? ""),
    userId: userId(req),
  }),
  message: "Payment cancelled",
}));
