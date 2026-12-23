import type { Response } from "express";
import { z } from "zod";
import type { AuthRequest } from "@/middlewares/auth";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import logger from "@/utils/logger";
import { getAssocOwnerStatement } from "@/business/assoc/owner-statement.service";
import { getAssociationStatement } from "@/business/assoc/association-statement.service"; // brief 11 S11 (R7-AS-1)
import { listAssocReconciliations, listUnresolvedMismatches, resolveMismatch, runAssocReconciliation } from "@/business/assoc/reconciliation.service";
import { recordIdPattern } from "@/utils/record-id";

/**
 * Association owner statements and the three-way reconciliation (brief 8 section E).
 * The same shape as the admin report handlers: company from the session, query
 * validated with zod, `{ success, data }` back. Money is in integer minor units.
 */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");
const periodQuery = z.object({ from: day, to: day });
const periodBody = z.object({ periodStart: day, periodEnd: day });
const objectId = recordIdPattern(/^[a-f0-9]{24}$/i);

/** A period of whole UTC days, both inclusive. */
function period(from: string, to: string): { start: Date; end: Date } | null {
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T23:59:59.999Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return null;
  return { start, end };
}

function fail(res: Response, where: string, e: unknown) {
  const status = (e as { statusCode?: number })?.statusCode;
  if (status === 400 || status === 404 || status === 409) {
    const code = (e as { code?: unknown }).code; // brief 9 AS: layer 4's code
    return res.status(status).json({ success: false, error: (e as Error).message, ...(typeof code === "string" ? { code } : {}) });
  }
  logger.error(where, e);
  return res.status(500).json({ success: false, message: "Internal server error" });
}

/** GET /api/v1/admin/associations/:associationId/owners/:personId/statement?from=YYYY-MM-DD&to=YYYY-MM-DD */
export const getAssociationOwnerStatement = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { associationId, personId } = req.params;
    if (!objectId.test(associationId ?? "") || !objectId.test(personId ?? "")) {
      return res.status(400).json({ success: false, error: "associationId and personId must be ids" });
    }
    const parsed = periodQuery.safeParse(req.query);
    const range = parsed.success ? period(parsed.data.from, parsed.data.to) : null;
    if (!range) return res.status(400).json({ success: false, error: "from and to are required (YYYY-MM-DD, from <= to)" });
    const data = await getAssocOwnerStatement({ companyId, associationId, personId, from: range.start, to: range.end });
    return res.status(200).json({ success: true, data });
  } catch (e) {
    return fail(res, "getAssociationOwnerStatement", e);
  }
};

// ----- brief 11 S11 (round 7, R7-AS-1) -----
/** GET /api/v1/admin/associations/:associationId/statement?from=YYYY-MM-DD&to=YYYY-MM-DD: the association's own statement, with each exclusion's shortfall. */
export const getAssociationStatementHandler = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { associationId } = req.params;
    if (!objectId.test(associationId ?? "")) return res.status(400).json({ success: false, error: "associationId must be an id" });
    const parsed = periodQuery.safeParse(req.query);
    const range = parsed.success ? period(parsed.data.from, parsed.data.to) : null;
    if (!range) return res.status(400).json({ success: false, error: "from and to are required (YYYY-MM-DD, from <= to)" });
    const data = await getAssociationStatement({ companyId, associationId, from: range.start, to: range.end });
    return res.status(200).json({ success: true, data });
  } catch (e) {
    return fail(res, "getAssociationStatement", e);
  }
};
// ----- end brief 11 S11 -----

/** POST /api/v1/admin/associations/:associationId/reconciliations { periodStart, periodEnd } */
export const runAssociationReconciliation = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { associationId } = req.params;
    if (!objectId.test(associationId ?? "")) return res.status(400).json({ success: false, error: "associationId must be an id" });
    const parsed = periodBody.safeParse(req.body);
    const range = parsed.success ? period(parsed.data.periodStart, parsed.data.periodEnd) : null;
    if (!range) return res.status(400).json({ success: false, error: "periodStart and periodEnd are required (YYYY-MM-DD)" });
    const { row, result } = await runAssocReconciliation({ companyId, associationId, periodStart: range.start, periodEnd: range.end });
    // brief 9 AS (R6-C-2): the identity's four terms, printed, whether it matched or not.
    return res.status(201).json({ success: true, data: { ...row, failed: result.failed, identity: result.identity } });
  } catch (e) {
    return fail(res, "runAssociationReconciliation", e);
  }
};

/** GET /api/v1/admin/associations/:associationId/reconciliations */
export const listAssociationReconciliations = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { associationId } = req.params;
    if (!objectId.test(associationId ?? "")) return res.status(400).json({ success: false, error: "associationId must be an id" });
    const data = await listAssocReconciliations({ companyId, associationId });
    return res.status(200).json({ success: true, data });
  } catch (e) {
    return fail(res, "listAssociationReconciliations", e);
  }
};

// ----- brief 9 AS (A2 E-10) -----
/** GET /api/v1/admin/associations/:associationId/reconciliations/unresolved */
export const listUnresolvedReconciliations = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { associationId } = req.params;
    if (!objectId.test(associationId ?? "")) return res.status(400).json({ success: false, error: "associationId must be an id" });
    return res.status(200).json({ success: true, data: await listUnresolvedMismatches({ companyId, associationId }) });
  } catch (e) {
    return fail(res, "listUnresolvedReconciliations", e);
  }
};

const resolveBody = z.object({ matchedReconciliationId: z.string().regex(objectId), reason: z.string(), correctingDocument: z.string() });

/** POST /api/v1/admin/associations/:associationId/reconciliations/:reconciliationId/resolve { matchedReconciliationId, reason, correctingDocument } */
export const resolveReconciliation = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { associationId, reconciliationId } = req.params;
    if (!objectId.test(associationId ?? "") || !objectId.test(reconciliationId ?? "")) return res.status(400).json({ success: false, error: "ids required" });
    const parsed = resolveBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const data = await resolveMismatch({ companyId, associationId, reconciliationId, ...parsed.data, resolvedById: (req as { user?: { id?: string } }).user?.id ?? null });
    return res.status(201).json({ success: true, data });
  } catch (e) {
    return fail(res, "resolveReconciliation", e);
  }
};
// ----- end brief 9 AS -----
