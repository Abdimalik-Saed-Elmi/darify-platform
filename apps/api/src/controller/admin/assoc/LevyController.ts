import { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { AppError } from "@/utils/errors";
import type { AuthRequest } from "@/types/authTypes";
import { JournalRuleError } from "@/services/books/journal-rules";
import { ApportionError } from "@/utils/apportion";
import { LevyPlanError } from "@/areas/assoc/levy-apportionment";
import { createAssocBudget, listAssocBudgets, listLevies, runLevyRun } from "@/areas/assoc/levy-run.service";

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

/** "YYYY-MM-DD" -> local midnight, as PM's billing periods are held. */
function parseDay(value: unknown, field: string): Date {
  const m = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim()) : null;
  if (!m) throw new BadRequest(`${field} must be a date (YYYY-MM-DD)`);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getMonth() !== Number(m[2]) - 1) throw new BadRequest(`${field} must be a valid date`);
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

/** POST /assoc/associations/:associationId/levy-runs { periodStart } — idempotent per period. */
export const postLevyRun = handle("run the levies", async (req, companyId) => {
  const out = await runLevyRun({
    companyId,
    associationId: req.params.associationId,
    periodStart: parseDay(req.body?.periodStart, "periodStart"),
    createdById: userId(req),
  });
  return out.status === "CREATED"
    ? { status: 201, data: out, message: `${out.levies.length} levies issued` }
    : { status: 200, data: out, message: "This period's levies were already issued; nothing was changed" };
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
