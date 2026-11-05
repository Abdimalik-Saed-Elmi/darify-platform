import type { Response, NextFunction } from "express";
import type { AuthRequest } from "@/middlewares/auth";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Blocks mutating requests when company is in read-only mode. */
export const requireWritableCompany = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!MUTATING_METHODS.has(req.method)) {
    next();
    return;
  }

  if (req.companyAccess?.readOnly) {
    res.status(403).json({
      success: false,
      error:
        "Your company account is in read-only mode. Contact your administrator to renew or reactivate.",
      code: "COMPANY_READ_ONLY",
      reason: req.companyAccess.reason,
    });
    return;
  }

  next();
};
