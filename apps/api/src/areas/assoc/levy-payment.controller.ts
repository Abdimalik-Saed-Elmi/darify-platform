import type { Request, Response } from "express";
import { z } from "zod";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { JournalRuleError } from "@/services/books/journal-rules";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import { levyArrears, sendLevyArrearsReminders } from "./levy-arrears.service";
import { correctLevyPaymentNow, LevyPaymentError, listLevyPayments, recordLevyPaymentNow } from "./levy-payments.service";
import { AccessRefused, accessRefusalBody } from "@/areas/platform/access/access-refusal"; // brief 9 integration: layer 4 is SW's refusal
import { getLevyReceipt } from "./levy-printables";
import { recordIdPattern } from "@/utils/record-id";

/**
 * HTTP for levy payments and arrears (brief 8, section D), in the pattern of
 * PM's PaymentController: zod body, company from the request, 400 for a broken
 * rule, 404 / 409 where PM answers them. Mounted under
 * /api/v1/admin/associations/:associationId (src/routes/admin/index.ts).
 */

type Db = Parameters<typeof listLevyPayments>[0];
const db = () => prisma as unknown as Db;
const userId = (req: Request) => (req as { user?: { id: string } }).user?.id ?? null;

const minor = z.number().int().positive();
const objectId = z.string().regex(recordIdPattern(/^[a-f0-9]{24}$/i), "Not an id");

export const levyPaymentCreateSchema = z.object({
  personId: objectId,
  amountMinor: minor,
  paidAt: z.coerce.date(),
  accountId: objectId.optional(),
  paymentMethodId: objectId.optional(),
  levyIds: z.array(objectId).optional(),
  notes: z.string().max(1000).optional(),
});

export const levyPaymentCorrectSchema = z.object({
  reason: z.string().trim().min(1, "Give a reason for cancelling this payment"),
  replacement: z
    .object({
      amountMinor: minor,
      paidAt: z.coerce.date(),
      accountId: objectId.optional(),
      paymentMethodId: objectId.optional(),
      levyIds: z.array(objectId).optional(),
      notes: z.string().max(1000).optional(),
    })
    .optional(),
});

function fail(res: Response, error: unknown, what: string) {
  if (error instanceof LevyPaymentError) return res.status(error.status).json({ success: false, error: error.message, code: error.code });
  // brief 9 AS, layer 4 (record scope).
  if (error instanceof AccessRefused) return res.status(error.statusCode).json(accessRefusalBody(error));
  if (error instanceof JournalRuleError) return res.status(400).json({ success: false, error: error.message });
  const rule = cashAndBankRuleMessage(error);
  if (rule) return res.status(400).json({ success: false, error: rule });
  logger.error(`Error ${what}:`, error);
  return res.status(500).json({ success: false, error: `Failed ${what}` });
}

/** POST /associations/:associationId/levy-payments (manual: cash or bank). */
export const createLevyPayment = async (req: Request, res: Response) => {
  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return;
  const parsed = levyPaymentCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
  try {
    const out = await recordLevyPaymentNow({ ...parsed.data, companyId, associationId: req.params.associationId, recordedById: userId(req) });
    return res.status(201).json({ success: true, data: { ...out.payment, allocations: out.allocations, fit: out.fit }, message: "Levy payment recorded" });
  } catch (error) {
    return fail(res, error, "recording levy payment");
  }
};

/** POST /associations/:associationId/levy-payments/:levyPaymentId/correct — cancel by Reversal, optionally re-record. */
export const correctLevyPayment = async (req: Request, res: Response) => {
  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return;
  const parsed = levyPaymentCorrectSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
  try {
    // brief 9 AS: the record-scope check (layer 4) is in the service, so every caller has it.
    const out = await correctLevyPaymentNow({
      companyId,
      associationId: req.params.associationId,
      levyPaymentId: req.params.levyPaymentId,
      reason: parsed.data.reason,
      cancelledById: userId(req),
      replacement: parsed.data.replacement ?? null,
    });
    return res.json({
      success: true,
      data: { cancelled: out.cancelled, replacement: out.replacement ? { ...out.replacement.payment, allocations: out.replacement.allocations } : null },
      message: out.replacement ? "Levy payment corrected" : "Levy payment cancelled",
    });
  } catch (error) {
    return fail(res, error, "correcting levy payment");
  }
};

/** GET /associations/:associationId/levy-payments?personId= */
export const listAssociationLevyPayments = async (req: Request, res: Response) => {
  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return;
  try {
    const data = await listLevyPayments(db(), {
      companyId,
      associationId: req.params.associationId,
      personId: typeof req.query.personId === "string" ? req.query.personId : undefined,
      includeCancelled: req.query.includeCancelled !== "false",
    });
    return res.json({ success: true, data });
  } catch (error) {
    return fail(res, error, "listing levy payments");
  }
};

/** GET /associations/:associationId/arrears?asOf=YYYY-MM-DD */
export const getAssociationArrears = async (req: Request, res: Response) => {
  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return;
  const asOf = typeof req.query.asOf === "string" && req.query.asOf ? new Date(req.query.asOf) : new Date();
  if (Number.isNaN(asOf.getTime())) return res.status(400).json({ success: false, error: "asOf is not a date" });
  try {
    const data = await levyArrears(db(), { companyId, associationId: req.params.associationId, asOf });
    return res.json({ success: true, data });
  } catch (error) {
    return fail(res, error, "reading levy arrears");
  }
};

/** POST /associations/:associationId/arrears/send-reminders — SMS to owners with overdue levies. */
export const sendAssociationArrearsReminders = async (req: Request, res: Response) => {
  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return;
  try {
    const out = await sendLevyArrearsReminders({ companyId, associationId: req.params.associationId, createdById: userId(req) });
    if (out.status === "SKIPPED_MODULE_OFF") {
      return res.status(403).json({ success: false, error: "This module is not enabled for your company.", code: "MODULE_DISABLED", module: "assoc" });
    }
    return res.json({ success: true, data: out.results });
  } catch (error) {
    return fail(res, error, "sending levy reminders");
  }
};

// ----- brief 9 AS -----
/** GET /associations/:associationId/levy-payments/:levyPaymentId/receipt: the receipt's printable data (R6-D-3). */
export const getLevyPaymentReceipt = async (req: Request, res: Response) => {
  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return;
  try {
    const data = await getLevyReceipt({ companyId, associationId: req.params.associationId, levyPaymentId: req.params.levyPaymentId });
    return res.json({ success: true, data });
  } catch (error) {
    return fail(res, error, "reading the levy receipt");
  }
};
// ----- end brief 9 AS -----
