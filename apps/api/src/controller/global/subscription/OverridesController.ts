import { Request, Response } from "express";
import {
  companyBillingPicture,
  grantOverride,
  listOverrides,
  OverrideRuleError,
  revokeOverride,
} from "@/services/company-override.service";
import { createAuditLog } from "@/lib/audit-log-writer";
import { grantOverrideSchema, revokeOverrideSchema } from "@/validation/global/subscription/OverrideValidation";

/**
 * OVERRIDES ON ONE COMPANY (item 3; the owner, PLATFORM.md section 2). Platform staff only - these
 * sit under /api/v1/global, which is GLOBAL_ADMIN-gated.
 *
 * "Discounts are overrides on a company, never a new secret plan" (his section 3, rule 4), which is
 * why there is no route here that touches a plan.
 */
const actor = (req: Request) => (req as unknown as { user?: { id?: string } }).user?.id ?? null;

const fail = (res: Response, error: unknown, fallback: string) => {
  if (error instanceof OverrideRuleError) {
    return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
  }
  console.error(fallback, error);
  return res.status(500).json({ success: false, error: fallback });
};

export const getCompanyOverrides = async (req: Request, res: Response) => {
  try {
    const includeRevoked = req.query.includeRevoked === "true";
    const [overrides, billing] = await Promise.all([
      listOverrides(req.params.companyId, { includeRevoked }),
      companyBillingPicture(req.params.companyId),
    ]);
    return res.status(200).json({ success: true, data: { overrides, billing } });
  } catch (error) {
    return fail(res, error, "Failed to read the company's overrides");
  }
};

/** What this company pays and what it is entitled to, from the one calculation. */
export const getCompanyBilling = async (req: Request, res: Response) => {
  try {
    return res.status(200).json({ success: true, data: await companyBillingPicture(req.params.companyId) });
  } catch (error) {
    return fail(res, error, "Failed to work out what the company pays");
  }
};

export const postCompanyOverride = async (req: Request, res: Response) => {
  try {
    const parsed = grantOverrideSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const row = await grantOverride({
      companyId: req.params.companyId,
      ...parsed.data,
      startsOn: parsed.data.startsOn ? new Date(parsed.data.startsOn) : null,
      endsOn: parsed.data.endsOn ? new Date(parsed.data.endsOn) : null,
      actorUserId: actor(req),
    });
    await createAuditLog({
      action: "CREATE",
      entityType: "COMPANY_OVERRIDE",
      entityId: row.id,
      companyId: req.params.companyId,
      newData: { kind: row.kind, amount: row.amount, percent: row.percent, buildings: row.buildings, startsOn: row.startsOn, endsOn: row.endsOn, reason: row.reason },
      description: `Granted ${row.kind.replace(/_/g, " ")} to the company`,
      userId: actor(req) ?? undefined,
      ipAddress: req.socket?.remoteAddress,
      userAgent: req.get?.("user-agent"),
    });
    return res.status(201).json({ success: true, data: row });
  } catch (error) {
    return fail(res, error, "Failed to grant the override");
  }
};

export const postRevokeOverride = async (req: Request, res: Response) => {
  try {
    const parsed = revokeOverrideSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const row = await revokeOverride({ overrideId: req.params.overrideId, reason: parsed.data.reason, actorUserId: actor(req) });
    await createAuditLog({
      action: "UPDATE",
      entityType: "COMPANY_OVERRIDE",
      entityId: row.id,
      companyId: row.companyId,
      newData: { revokedAt: row.revokedAt, revokedReason: row.revokedReason },
      description: `Revoked ${row.kind.replace(/_/g, " ")}`,
      userId: actor(req) ?? undefined,
      ipAddress: req.socket?.remoteAddress,
      userAgent: req.get?.("user-agent"),
    });
    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    return fail(res, error, "Failed to revoke the override");
  }
};
