import { NextFunction, Response } from "express";
import type { AuthRequest } from "@/middlewares/auth";
import { resolveUtilityContext } from "@/controller/utility/utility.helpers";
import { answerRequestFault } from "@/lib/request-fault";

/**
 * Injects parent property company id for shared company-scoped integration settings.
 *
 * Phase 4 (the owner, 15 November 2026). **This middleware is mounted on no route today** - the
 * only other mention of it in `src` is the architecture map - so it cannot hang a request as it
 * stands. It is given the same guard as `requireManagerScope` anyway, because an unmounted
 * middleware is one line away from being a live one.
 */
export async function injectUtilityParentCompany(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) {
  let ctx: Awaited<ReturnType<typeof resolveUtilityContext>>;
  try {
    ctx = await resolveUtilityContext(req, res);
  } catch (fault) {
    await answerRequestFault(res, "injectUtilityParentCompany", fault);
    return;
  }
  if (!ctx) return;
  if (req.user) {
    req.user.companyId = ctx.parentCompanyId;
  }
  next();
}
