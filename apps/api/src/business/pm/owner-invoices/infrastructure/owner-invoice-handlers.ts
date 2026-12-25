import type { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import { InvoiceStatus } from "@prisma/client";
import type { ZodTypeAny, z } from "zod";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { denyIfManagerOwnerDenied } from "@/utils/manager-scope";
import { createAuditLogger, EntityType } from "@/lib/audit-logger";
import {
  OwnerInvoiceError,
  assertInScope,
  cancelOwnerInvoice,
  cancelOwnerInvoicePayment,
  createOwnerInvoice,
  draftOwnerInvoice,
  generateOwnerInvoices,
  getOwnerInvoiceDetail,
  getOwnerInvoicePayment,
  ownerInvoiceDetailForScope,
  ownerInvoiceForScope,
  ownerInvoiceListSelect,
  ownerInvoicePaymentSelect,
  ownerInvoicePaymentVisibleWhere,
  ownerInvoicePaymentsForScope,
  ownerInvoiceVisibleWhere,
  previewOwnerInvoiceGeneration,
  recordOwnerInvoicePayment,
  type BuildingScope,
} from "@/services/owner-invoice/owner-invoice.service";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import {
  getOwnerInvoiceMessageContext,
  getOwnerReceiptMessageContext,
  sendOwnerMessage,
  type OwnerMessageKind,
} from "@/services/owner-invoice/owner-invoice-messaging.service";
import {
  isOwnerInvoicePastDue,
  monthPeriod,
  roundMoney,
} from "@/services/owner-invoice/owner-invoice-rules";
import {
  ownerInvoiceCancelSchema,
  ownerInvoiceCreateSchema,
  ownerInvoiceDraftQuerySchema,
  ownerInvoiceGenerateSchema,
  ownerInvoiceListQuerySchema,
  ownerInvoiceMonthQuerySchema,
  ownerInvoicePaymentCreateSchema,
  ownerInvoicePaymentListQuerySchema,
  ownerInvoiceSendSchema,
} from "@/validation/admin/financial/OwnerInvoiceValidation";

/**
 * Financial → Owner Invoices (ADR 0004). Mounted under /admin/financial and
 * /manager/financial; building managers see Owner Invoices with a line in
 * one of their Buildings and may change or send only those wholly inside them,
 * and see the payments of those only.
 */

const userId = (req: Request) =>
  (req as { user?: { id?: string } }).user?.id ?? null;

const scopeOf = (req: Request): BuildingScope =>
  req.managerScope?.buildingIds ?? null;

function parse<S extends ZodTypeAny>(
  schema: S,
  input: unknown,
  res: Response,
): z.infer<S> | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    return null;
  }
  return parsed.data;
}

function fail(res: Response, error: unknown, fallback: string) {
  if (error instanceof OwnerInvoiceError) {
    return res
      .status(error.status)
      .json({ success: false, error: error.message, code: error.code });
  }
  const ruleMessage = cashAndBankRuleMessage(error);
  if (ruleMessage) return res.status(400).json({ success: false, error: ruleMessage });
  logger.error(fallback, error);
  return res.status(500).json({ success: false, error: fallback });
}

function audit(req: Request) {
  try {
    return createAuditLogger(req as never);
  } catch {
    return null;
  }
}

/** Unpaid Owner Invoices past their due day carry `isOverdue` (badge for PARTIALLY_PAID too). */
function withOverdue<T extends { status: string; balance: number; dueDate: Date }>(row: T) {
  return { ...row, isOverdue: isOwnerInvoicePastDue(row) };
}

function listWhere(
  companyId: string,
  scope: BuildingScope,
  q: z.infer<typeof ownerInvoiceListQuerySchema>,
): Prisma.OwnerInvoiceWhereInput {
  const and: Prisma.OwnerInvoiceWhereInput[] = [
    { companyId },
    ownerInvoiceVisibleWhere(scope),
  ];
  if (q.ownerId) and.push({ ownerId: q.ownerId });
  if (q.month) and.push({ periodStart: monthPeriod(q.month).start });
  if (q.status === "UNPAID") {
    and.push({
      status: { in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE] },
    });
  } else if (q.status) {
    and.push({ status: q.status });
  }
  if (q.search) {
    and.push({
      OR: [
        { invoiceNumber: { contains: q.search, mode: "insensitive" } },
        { owner: { name: { contains: q.search, mode: "insensitive" } } },
        { owner: { email: { contains: q.search, mode: "insensitive" } } },
      ],
    });
  }
  return { AND: and };
}

/** The lines' Buildings and amounts, read to give a manager his own part of an invoice; they are not in the answer. */
const lineShareSelect = { lines: { select: { buildingId: true, amount: true } } } satisfies Prisma.OwnerInvoiceSelect;

/** GET /financial/owner-invoices */
export const listOwnerInvoices = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const q = parse(ownerInvoiceListQuerySchema, req.query, res);
    if (!q) return;
    const page = q.page ?? 1;
    const limit = q.limit ?? 10;
    const scope = scopeOf(req);
    const where = listWhere(companyId, scope, q);
    const [rows, totalItems] = await Promise.all([
      prisma.ownerInvoice.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ periodStart: "desc" }, { invoiceNumber: "desc" }],
        select: { ...ownerInvoiceListSelect, ...lineShareSelect },
      }),
      prisma.ownerInvoice.count({ where }),
    ]);
    return res.status(200).json({
      success: true,
      data: rows.map(({ lines, ...row }) => ownerInvoiceForScope(scope, withOverdue(row), lines)),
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

/** GET /financial/owner-invoices/kpis?month&ownerId */
export const getOwnerInvoiceKpis = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const q = parse(ownerInvoiceListQuerySchema, req.query, res);
    if (!q) return;
    const scope = scopeOf(req);
    const where = listWhere(companyId, scope, { ...q, status: undefined, search: undefined });
    const rows = await prisma.ownerInvoice.findMany({
      where: { AND: [where, { status: { not: InvoiceStatus.CANCELLED } }] },
      select: { unitCount: true, totalAmount: true, paidAmount: true, balance: true, status: true, dueDate: true, ...lineShareSelect },
    });
    const overdue = rows.filter((r) => isOwnerInvoicePastDue(r));
    // What is counted for a manager: his own lines' amounts; a total holding a figure he is not given is left out too.
    const given = (of: typeof rows) => of.map((r) => ownerInvoiceForScope(scope, r, r.lines));
    const sum = (figures: Array<number | null>) =>
      figures.some((n) => n === null) ? null : roundMoney(figures.reduce<number>((s, n) => s + (n ?? 0), 0));
    return res.status(200).json({
      success: true,
      data: {
        count: rows.length,
        billed: sum(given(rows).map((r) => r.totalAmount)),
        collected: sum(given(rows).map((r) => r.paidAmount)),
        outstanding: sum(given(rows).map((r) => r.balance)),
        overdueCount: overdue.length,
        overdueAmount: sum(given(overdue).map((r) => r.balance)),
      },
    });
  } catch (error) {
    return fail(res, error, "Failed to load owner invoice totals");
  }
};

/** GET /financial/owner-invoices/draft?ownerId&month — prefilled lines for New Owner Invoice. */
export const getOwnerInvoiceDraft = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const q = parse(ownerInvoiceDraftQuerySchema, req.query, res);
    if (!q) return;
    const data = await draftOwnerInvoice({ companyId, ...q, scope: scopeOf(req) });
    // No Unit that month, so the lines say nothing about the Owner, and the answer holds the Owner's balance.
    if (!data.lines.length && (await denyIfManagerOwnerDenied(req, res, companyId, q.ownerId, { orNew: true }))) return;
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "Failed to prepare owner invoice");
  }
};

/** GET /financial/owner-invoices/generate/preview?month */
export const previewGenerateOwnerInvoices = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const q = parse(ownerInvoiceMonthQuerySchema, req.query, res);
    if (!q) return;
    const data = await previewOwnerInvoiceGeneration({
      companyId,
      month: q.month,
      scope: scopeOf(req),
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "Failed to preview owner invoices");
  }
};

/** POST /financial/owner-invoices/generate */
export const generateOwnerInvoicesHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const body = parse(ownerInvoiceGenerateSchema, req.body, res);
    if (!body) return;
    const data = await generateOwnerInvoices({
      companyId,
      ...body,
      createdById: userId(req),
      scope: scopeOf(req),
    });
    await audit(req)?.logCreate(
      EntityType.INVOICE,
      `owner-invoices-${data.period.key}`,
      { created: data.created.map((c) => c.invoiceNumber), skipped: data.skipped.length },
      `Generated ${data.created.length} owner invoice(s) for ${data.period.key}`,
    );
    return res.status(201).json({
      success: true,
      data,
      message: `Created ${data.created.length} owner invoice(s)`,
    });
  } catch (error) {
    return fail(res, error, "Failed to generate owner invoices");
  }
};

/** POST /financial/owner-invoices */
export const createOwnerInvoiceHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const body = parse(ownerInvoiceCreateSchema, req.body, res);
    if (!body) return;
    const invoice = await createOwnerInvoice({
      companyId,
      ...body,
      createdById: userId(req),
      scope: scopeOf(req),
    });
    await audit(req)?.logCreate(
      EntityType.INVOICE,
      invoice.id,
      { invoiceNumber: invoice.invoiceNumber, ownerId: body.ownerId, total: invoice.totalAmount },
      `Created owner invoice ${invoice.invoiceNumber}`,
    );
    return res.status(201).json({ success: true, data: invoice, message: "Owner invoice created" });
  } catch (error) {
    return fail(res, error, "Failed to create owner invoice");
  }
};

/** GET /financial/owner-invoices/:ownerInvoiceId */
export const getOwnerInvoiceById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const scope = scopeOf(req);
    const data = await getOwnerInvoiceDetail(
      companyId,
      req.params.ownerInvoiceId,
      ownerInvoiceVisibleWhere(scope),
    );
    return res.status(200).json({ success: true, data: await ownerInvoiceDetailForScope(companyId, scope, withOverdue(data)) });
  } catch (error) {
    return fail(res, error, "Failed to load owner invoice");
  }
};

/** POST /financial/owner-invoices/:ownerInvoiceId/cancel {reason} */
export const cancelOwnerInvoiceHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const body = parse(ownerInvoiceCancelSchema, req.body, res);
    if (!body) return;
    const invoice = await cancelOwnerInvoice({
      companyId,
      invoiceId: req.params.ownerInvoiceId,
      reason: body.reason,
      userId: userId(req),
      scope: scopeOf(req),
    });
    await audit(req)?.logUpdate(
      EntityType.INVOICE,
      invoice.id,
      {},
      { status: "CANCELLED", cancelReason: body.reason },
      `Cancelled owner invoice ${invoice.invoiceNumber}: ${body.reason}`,
    );
    return res.status(200).json({ success: true, data: invoice, message: "Owner invoice cancelled" });
  } catch (error) {
    return fail(res, error, "Failed to cancel owner invoice");
  }
};

/** POST /financial/owner-invoices/:ownerInvoiceId/payments */
export const recordOwnerInvoicePaymentHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const body = parse(ownerInvoicePaymentCreateSchema, req.body, res);
    if (!body) return;
    const payment = await recordOwnerInvoicePayment({
      companyId,
      invoiceId: req.params.ownerInvoiceId,
      ...body,
      recordedById: userId(req),
      scope: scopeOf(req),
    });
    await audit(req)?.logPayment(
      EntityType.PAYMENT,
      payment.id,
      { receiptNumber: payment.receiptNumber, amount: payment.amount, source: payment.source },
      `Owner invoice payment ${payment.receiptNumber} on ${payment.ownerInvoice.invoiceNumber}`,
    );
    const [data] = await ownerInvoicePaymentsForScope(companyId, scopeOf(req), [payment]);
    return res.status(201).json({ success: true, data, message: "Payment recorded" });
  } catch (error) {
    return fail(res, error, "Failed to record owner invoice payment");
  }
};

/** GET /financial/owner-invoice-payments */
export const listOwnerInvoicePayments = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const q = parse(ownerInvoicePaymentListQuerySchema, req.query, res);
    if (!q) return;
    const page = q.page ?? 1;
    const limit = q.limit ?? 10;
    const scope = scopeOf(req);
    const and: Prisma.OwnerInvoicePaymentWhereInput[] = [{ companyId }];
    if (scope) and.push(ownerInvoicePaymentVisibleWhere(scope));
    if (q.ownerId) and.push({ ownerId: q.ownerId });
    if (q.ownerInvoiceId) and.push({ ownerInvoiceId: q.ownerInvoiceId });
    if (!q.includeCancelled) and.push({ isCancelled: false });
    if (q.search) {
      and.push({
        OR: [
          { receiptNumber: { contains: q.search, mode: "insensitive" } },
          { reference: { contains: q.search, mode: "insensitive" } },
          { ownerInvoice: { invoiceNumber: { contains: q.search, mode: "insensitive" } } },
          { owner: { name: { contains: q.search, mode: "insensitive" } } },
        ],
      });
    }
    const where = { AND: and };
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
      data: await ownerInvoicePaymentsForScope(companyId, scope, rows),
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(Math.ceil(totalItems / limit), 1),
      },
    });
  } catch (error) {
    return fail(res, error, "Failed to list owner invoice payments");
  }
};

/** GET /financial/owner-invoice-payments/:paymentId */
export const getOwnerInvoicePaymentById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const scope = scopeOf(req);
    const payment = await getOwnerInvoicePayment(companyId, req.params.paymentId, ownerInvoicePaymentVisibleWhere(scope));
    const [data] = await ownerInvoicePaymentsForScope(companyId, scope, [payment]);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "Failed to load owner invoice payment");
  }
};

/** POST /financial/owner-invoice-payments/:paymentId/cancel {reason} */
export const cancelOwnerInvoicePaymentHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const body = parse(ownerInvoiceCancelSchema, req.body, res);
    if (!body) return;
    const payment = await cancelOwnerInvoicePayment({
      companyId,
      paymentId: req.params.paymentId,
      reason: body.reason,
      userId: userId(req),
      scope: scopeOf(req),
    });
    await audit(req)?.logUpdate(
      EntityType.PAYMENT,
      payment.id,
      {},
      { isCancelled: true, cancelReason: body.reason },
      `Cancelled owner invoice payment ${payment.receiptNumber}: ${body.reason}`,
    );
    const [data] = await ownerInvoicePaymentsForScope(companyId, scopeOf(req), [payment]);
    return res.status(200).json({ success: true, data, message: "Payment cancelled" });
  } catch (error) {
    return fail(res, error, "Failed to cancel owner invoice payment");
  }
};

// ------------------------------------------------------------------ messaging

/** Not found when the manager is not given the invoice or the payment; `whole`, refused when he is given part of the invoice. */
async function assertVisible(
  req: Request,
  companyId: string,
  kind: OwnerMessageKind,
  id: string,
  whole = false,
) {
  const scope = scopeOf(req);
  if (!scope) return;
  if (kind === "invoice") {
    const { lines } = await getOwnerInvoiceDetail(companyId, id, ownerInvoiceVisibleWhere(scope));
    if (whole) assertInScope(scope, lines.map((l) => l.buildingId));
  } else {
    await getOwnerInvoicePayment(companyId, id, ownerInvoicePaymentVisibleWhere(scope));
  }
}

function messageContextHandler(kind: OwnerMessageKind, param: string) {
  return async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const id = req.params[param];
      await assertVisible(req, companyId, kind, id);
      const data =
        kind === "invoice"
          ? await getOwnerInvoiceMessageContext(companyId, id, scopeOf(req))
          : await getOwnerReceiptMessageContext(companyId, id);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return fail(res, error, "Failed to load message context");
    }
  };
}

function sendHandler(kind: OwnerMessageKind, param: string) {
  return async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const body = parse(ownerInvoiceSendSchema, req.body, res);
      if (!body) return;
      const id = req.params[param];
      await assertVisible(req, companyId, kind, id, true);
      const { results } = await sendOwnerMessage({
        companyId,
        kind,
        id,
        sentByUserId: userId(req),
        channels: body.channels,
        toPhone: body.toPhone,
        toEmail: body.toEmail,
        attachPdf: body.attachPdf,
        pdf: body.pdf
          ? { base64: body.pdf.base64, filename: body.pdf.filename || `${kind}-${id}.pdf` }
          : undefined,
        messages: body.messages,
      });
      const anySuccess = results.some((r) => r.success);
      return res.status(anySuccess ? 200 : 422).json({
        success: anySuccess,
        data: { results },
        message: anySuccess ? "Sent" : "All selected channels failed to send",
      });
    } catch (error) {
      if (error instanceof Error && !(error instanceof OwnerInvoiceError)) {
        return res.status(400).json({ success: false, error: error.message });
      }
      return fail(res, error, "Failed to send");
    }
  };
}

export const getOwnerInvoiceMessageContextHandler = messageContextHandler("invoice", "ownerInvoiceId");
export const sendOwnerInvoiceHandler = sendHandler("invoice", "ownerInvoiceId");
export const getOwnerReceiptMessageContextHandler = messageContextHandler("receipt", "paymentId");
export const sendOwnerReceiptHandler = sendHandler("receipt", "paymentId");
