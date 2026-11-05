import { NextFunction, Response } from "express";
import type { AuthRequest } from "@/middlewares/auth";
import { resolveUtilityContext } from "@/controller/utility/utility.helpers";

/** Injects parent property company id for shared company-scoped integration settings. */
export async function injectUtilityParentCompany(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) {
  const ctx = await resolveUtilityContext(req, res);
  if (!ctx) return;
  if (req.user) {
    req.user.companyId = ctx.parentCompanyId;
  }
  next();
}
