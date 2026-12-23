import { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { AppError } from "@/utils/errors";
import type { AuthRequest } from "@/types/authTypes";
import { JournalRuleError } from "@/services/books/journal-rules";
import { ApportionError } from "@/utils/apportion";
import { LevyPlanError } from "@/business/assoc/levy-apportionment";
import {
  cancelAssocBudget,
  createAssocBudget,
  listAssocBudgets,
  listLevies,
  listLevyExclusions,
  LevyRunIncompleteError,
  recordLevyExclusion,
  runLevyRun,
} from "@/business/assoc/levy-run.service";
import { getLevyNotice } from "@/business/assoc/levy-printables";
import { AccessRefused, accessRefusalBody } from "@/platform/access/access-refusal"; // brief 9 integration: layer 4 is SW's refusal
import { parseUtcDay } from "@/business/assoc/utc-period";

/**
 * Association budgets and levy runs (admin). The same handler shape as
 * AccountingController: { success, data, message? }, rule errors as 4xx.
 * Money is integer minor units in and out (ADR-010).
 */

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
      if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, error: error.message });
      // brief 9 AS: layer 4 (record scope), and a run left incomplete (C-4 / C-9).
      if (error instanceof AccessRefused) return res.status(error.statusCode).json(accessRefusalBody(error));
      if (error instanceof LevyRunIncompleteError) return res.status(error.statusCode).json({ success: false, error: error.message, code: "LEVY_RUN_INCOMPLETE" });
      if (error instanceof LevyPlanError) {
        return res.status(400).json({ success: false, error: error.message, ...(error.details ? { details: error.details } : {}) });
      }
      if (error instanceof JournalRuleError || error instanceof ApportionError) {
        return res.status(400).json({ success: false, error: error.message });
      }
      logger.error(`Association levies: ${name} failed:`, error);
      return res.status(500).json({ success: false, error: `Failed to ${name}` });
    }
  };
}

const userId = (req: Request) => (req as AuthRequest).user?.id ?? null;

class BadRequest extends AppError {
  constructor(message: string) {
    super(message, 400);
  }
}

/** "YYYY-MM-DD" -> UTC midnight (brief 9 AS, A1 C-8: levy periods are UTC days). */
function parseDay(value: unknown, field: string): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) throw new BadRequest(`${field} must be a date (YYYY-MM-DD)`);
  const d = parseUtcDay(value);
  if (!d) throw new BadRequest(`${field} must be a valid date`);
  return d;
}

function parseWhole(value: unknown, field: string): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isSafeInteger(n) || n < 0) throw new BadRequest(`${field} must be a whole number, 0 or more`);
  return n;
}

/** POST /assoc/associations/:associationId/budgets { periodStart, periodMonths?, totalMinor, memo? } */
export const postBudget = handle("create the budget", async (req, companyId) => {
  const body = req.body ?? {};
  const budget = await createAssocBudget({
    companyId,
    associationId: req.params.associationId,
    periodStart: parseDay(body.periodStart, "periodStart"),
    periodMonths: body.periodMonths === undefined ? 1 : parseWhole(body.periodMonths, "periodMonths"),
    totalMinor: parseWhole(body.totalMinor, "totalMinor"),
    memo: typeof body.memo === "string" ? body.memo.trim() || null : null,
    createdById: userId(req),
  });
  return { status: 201, data: budget, message: "Budget created" };
});

/** GET /assoc/associations/:associationId/budgets */
export const getBudgets = handle("list the budgets", async (req, companyId) => ({
  data: await listAssocBudgets(companyId, req.params.associationId),
}));

// ----- brief 11 S11 (round 7, R7-AS-6) -----
/** POST /assoc/associations/:associationId/budgets/:budgetId/cancel { reason }: the append-only, attributed cancellation; refused once a run exists. */
export const postBudgetCancellation = handle("cancel the budget", async (req, companyId) => {
  const body = req.body ?? {};
  const data = await cancelAssocBudget({
    companyId,
    associationId: req.params.associationId,
    budgetId: req.params.budgetId,
    reason: typeof body.reason === "string" ? body.reason : "",
    cancelledById: userId(req),
  });
  return { status: 201, data, message: `Budget cancelled; ${data.releasedMonths} month(s) released` };
});
// ----- end brief 11 S11 -----

/** POST /assoc/associations/:associationId/levy-runs { periodStart } — idempotent per period. */
export const postLevyRun = handle("run the levies", async (req, companyId) => {
  const out = await runLevyRun({
    companyId,
    associationId: req.params.associationId,
    periodStart: parseDay(req.body?.periodStart, "periodStart"),
    createdById: userId(req),
  });
  if (out.status === "CREATED") return { status: 201, data: out, message: `${out.levies.length} levies issued` };
  if (out.status === "RESUMED") return { status: 200, data: out, message: "An interrupted run for this period was completed" };
  // brief 9 AS (C-9): never "already issued" for a run that is still issuing.
  if (out.status === "IN_PROGRESS") return { status: 202, data: out, message: "This period's levies are being issued by another request; nothing was changed" };
  return { status: 200, data: out, message: "This period's levies were already issued; nothing was changed" };
});

/** GET /assoc/associations/:associationId/levies?periodStart=&personId=&unitId= */
export const getLevies = handle("list the levies", async (req, companyId) => {
  const q = req.query as Record<string, string | undefined>;
  return {
    data: await listLevies({
      companyId,
      associationId: req.params.associationId,
      ...(q.periodStart ? { periodStart: parseDay(q.periodStart, "periodStart") } : {}),
      ...(q.personId ? { personId: q.personId } : {}),
      ...(q.unitId ? { unitId: q.unitId } : {}),
    }),
  };
});

// ----- brief 9 AS -----
/** POST /assoc/associations/:associationId/levy-exclusions { periodStart, unitIds, reason } (R6-B-1). */
export const postLevyExclusion = handle("record the exclusion", async (req, companyId) => {
  const body = req.body ?? {};
  const unitIds = Array.isArray(body.unitIds) ? body.unitIds.filter((u: unknown): u is string => typeof u === "string") : [];
  const data = await recordLevyExclusion({
    companyId,
    associationId: req.params.associationId,
    periodStart: parseDay(body.periodStart, "periodStart"),
    unitIds,
    reason: typeof body.reason === "string" ? body.reason : "",
    excludedById: userId(req),
  });
  return { status: 201, data, message: `${data.length} Unit(s) excluded from this period's levy run` };
});

/** GET /assoc/associations/:associationId/levy-exclusions?periodStart= */
export const getLevyExclusions = handle("list the exclusions", async (req, companyId) => {
  const q = req.query as Record<string, string | undefined>;
  return { data: await listLevyExclusions(companyId, req.params.associationId, q.periodStart ? parseDay(q.periodStart, "periodStart") : undefined) };
});

/** GET /assoc/associations/:associationId/levies/:levyId/notice: the levy notice's printable data (R6-D-3). */
export const getLevyNoticeHandler = handle("read the levy notice", async (req, companyId) => ({
  data: await getLevyNotice({ companyId, associationId: req.params.associationId, levyId: req.params.levyId }),
}));
// ----- end brief 9 AS -----
