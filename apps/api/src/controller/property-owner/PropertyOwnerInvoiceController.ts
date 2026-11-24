import type { Response } from "express";
import type { AuthRequest } from "@/middlewares/auth";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { resolveEffectivePdfContext } from "@/utils/pdf-settings";
import {
  OwnerInvoiceError,
  getOwnerInvoiceDetail,
  getOwnerInvoicePayment,
  ownerInvoiceListSelect,
  ownerInvoicePaymentSelect,
} from "@/services/owner-invoice/owner-invoice.service";
import { isOwnerInvoicePastDue } from "@/services/owner-invoice/owner-invoice-rules";

/**
 * Owner portal: the signed-in Owner's own Owner Invoices and Owner Invoice
 * Payments, read-only, plus the Company's PDF branding for downloads.
 */

function ownerContext(req: AuthRequest, res: Response) {
  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return null;
  const ownerId = req.user?.id;
  if (!ownerId) {
    res.status(401).json({ success: false, error: "Unauthorized" });
    return null;
  }
  return { companyId, ownerId };
}

function pageParams(req: AuthRequest) {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
  return { page, limit };
}

function fail(res: Response, error: unknown, fallback: string) {
  if (error instanceof OwnerInvoiceError) {
    return res.status(error.status).json({ success: false, error: error.message });
  }
  logger.error(fallback, error);
  return res.status(500).json({ success: false, error: fallback });
}

/** GET /property-owner/owner-invoices */
export const listMyOwnerInvoices = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = ownerContext(req, res);
    if (!ctx) return;
    const { page, limit } = pageParams(req);
    const where = { companyId: ctx.companyId, ownerId: ctx.ownerId };
    const [rows, totalItems, open] = await Promise.all([
      prisma.ownerInvoice.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ periodStart: "desc" }, { invoiceNumber: "desc" }],
        select: ownerInvoiceListSelect,
      }),
      prisma.ownerInvoice.count({ where }),
      prisma.ownerInvoice.aggregate({
        where: { ...where, status: { in: ["PENDING", "PARTIALLY_PAID", "OVERDUE"] } },
        _sum: { balance: true },
      }),
    ]);
    return res.status(200).json({
      success: true,
      data: rows.map((r) => ({ ...r, isOverdue: isOwnerInvoicePastDue(r) })),
      meta: { outstanding: open._sum.balance ?? 0 },
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(Math.ceil(totalItems / limit), 1),
      },
    });
  } catch (error) {
    return fail(res, error, "Failed to list owner invoices");
  }
};

/** GET /property-owner/owner-invoices/:ownerInvoiceId */
export const getMyOwnerInvoice = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = ownerContext(req, res);
    if (!ctx) return;
    const data = await getOwnerInvoiceDetail(ctx.companyId, req.params.ownerInvoiceId, {
      ownerId: ctx.ownerId,
    });
    return res.status(200).json({
      success: true,
      data: { ...data, isOverdue: isOwnerInvoicePastDue(data) },
    });
  } catch (error) {
    return fail(res, error, "Failed to load owner invoice");
  }
};

/** GET /property-owner/owner-invoice-payments */
export const listMyOwnerInvoicePayments = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = ownerContext(req, res);
    if (!ctx) return;
    const { page, limit } = pageParams(req);
    const where = { companyId: ctx.companyId, ownerId: ctx.ownerId };
    const [rows, totalItems] = await Promise.all([
      prisma.ownerInvoicePayment.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
        select: ownerInvoicePaymentSelect,
      }),
      prisma.ownerInvoicePayment.count({ where }),
    ]);
    return res.status(200).json({
      success: true,
      data: rows,
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(Math.ceil(totalItems / limit), 1),
      },
    });
  } catch (error) {
    return fail(res, error, "Failed to list payments");
  }
};

/** GET /property-owner/owner-invoice-payments/:paymentId */
export const getMyOwnerInvoicePayment = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = ownerContext(req, res);
    if (!ctx) return;
    const data = await getOwnerInvoicePayment(ctx.companyId, req.params.paymentId, {
      ownerId: ctx.ownerId,
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "Failed to load payment");
  }
};

/** GET /property-owner/pdf-context — Company PDF branding for owner downloads. */
export const getOwnerPortalPdfContext = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await resolveEffectivePdfContext(companyId);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "Failed to load PDF settings");
  }
};
