/**
 * HTTP for the two writers of the four layers' data (platform):
 *
 * - PLATFORM STAFF (global admin, `/api/v1/global/entitlements/...`): read and change a Company's
 *   Entitlements. This is the only HTTP path that writes an Entitlement (ADR-027; R7-SW-1 default (a)).
 * - THE COMPANY'S ADMINISTRATOR (`/api/v1/admin/module-access/...`): read what the Company is entitled
 *   to and can use, and grant or revoke a Module for the Company's own users (layer 2), only within
 *   that entitlement. It has no route that writes an Entitlement.
 */
import type { Request, Response } from "express";
import { z } from "zod";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { describeCompanyEntitlements, EntitlementRuleError, setEntitlement } from "./entitlement.service";
import { listCompanyModuleAccess, ModuleAccessRuleError, setUserModuleAccess } from "./user-module-access.service";
import { recordIdPattern } from "@/utils/record-id";

type User = { id: string; role: string; companyId?: string; email?: string; name?: string };
const userOf = (req: Request) => (req as Request & { user?: User }).user;

const objectId = z.string().regex(recordIdPattern(/^[0-9a-f]{24}$/i), "must be an id");
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
  .transform((s) => new Date(`${s}T00:00:00.000Z`));

const setEntitlementBody = z.object({
  status: z.string(),
  source: z.string().optional(),
  startsOn: isoDate.optional(),
  endsOn: isoDate.nullable().optional(),
  reason: z.string(),
  paymentRef: z.string().max(200).nullable().optional(),
});

const setAccessBody = z.object({ granted: z.boolean(), reason: z.string().max(500).optional() });

function answer(res: Response, err: unknown, what: string) {
  if (err instanceof EntitlementRuleError || err instanceof ModuleAccessRuleError) {
    return res.status(err.statusCode).json({ success: false, code: err.code, error: err.message });
  }
  logger.error(`Error ${what}:`, err);
  return res.status(500).json({ success: false, error: `Failed ${what}` });
}

// ------------------------------------------------------------- platform staff

/** GET /global/entitlements/companies/:companyId */
export async function getCompanyEntitlements(req: Request, res: Response) {
  try {
    const companyId = objectId.safeParse(req.params.companyId);
    if (!companyId.success) return res.status(400).json({ success: false, error: "companyId must be an id" });
    return res.status(200).json({ success: true, data: await describeCompanyEntitlements(companyId.data) });
  } catch (err) {
    return answer(res, err, "reading the Company's entitlements");
  }
}

/** PUT /global/entitlements/companies/:companyId/:capability */
export async function putCompanyEntitlement(req: Request, res: Response) {
  try {
    const user = userOf(req);
    const companyId = objectId.safeParse(req.params.companyId);
    if (!companyId.success) return res.status(400).json({ success: false, error: "companyId must be an id" });
    const body = setEntitlementBody.safeParse(req.body);
    if (!body.success) return res.status(400).json({ success: false, error: body.error.flatten().fieldErrors });
    const out = await setEntitlement({
      companyId: companyId.data,
      capability: req.params.capability,
      status: body.data.status,
      source: body.data.source,
      startsOn: body.data.startsOn ?? null,
      endsOn: body.data.endsOn,
      reason: body.data.reason,
      paymentRef: body.data.paymentRef ?? null,
      actor: { userId: user?.id ?? "", role: user?.role ?? "" },
    });
    return res.status(200).json({ success: true, data: out });
  } catch (err) {
    return answer(res, err, "changing the Company's entitlement");
  }
}

// ------------------------------------------------------------- company admin (layer 2)

/** GET /admin/module-access */
export async function getModuleAccess(req: Request, res: Response) {
  try {
    const companyId = userOf(req)?.companyId;
    if (!companyId) return res.status(400).json({ success: false, error: "Company ID required" });
    const [entitlements, users] = await Promise.all([describeCompanyEntitlements(companyId), listCompanyModuleAccess(companyId)]);
    // The Company sees what it is entitled to and can use; the log of changes is platform staff's.
    return res.status(200).json({
      success: true,
      data: { modules: entitlements.map(({ changes: _changes, ...m }) => m), users },
    });
  } catch (err) {
    return answer(res, err, "reading module access");
  }
}

/** PUT /admin/module-access/users/:userId/:capability */
export async function putUserModuleAccess(req: Request, res: Response) {
  try {
    const user = userOf(req);
    if (!user?.companyId) return res.status(400).json({ success: false, error: "Company ID required" });
    const userId = objectId.safeParse(req.params.userId);
    if (!userId.success) return res.status(400).json({ success: false, error: "userId must be an id" });
    const body = setAccessBody.safeParse(req.body);
    if (!body.success) return res.status(400).json({ success: false, error: body.error.flatten().fieldErrors });
    const out = await setUserModuleAccess({
      companyId: user.companyId,
      userId: userId.data,
      capability: req.params.capability,
      granted: body.data.granted,
      reason: body.data.reason,
      actor: { userId: user.id },
    });
    await createAuditLog({
      action: "UPDATE",
      entityType: "USER_MODULE_ACCESS",
      entityId: out.row.id,
      oldData: { granted: out.before },
      // The reason goes ON the audit row, not only on the access row: the screen he called "not an
      // audit" reads this (the owner, PLATFORM.md section 4).
      newData: { userId: out.row.userId, capability: out.row.capability, granted: out.row.granted, reason: out.row.reason },
      description: `${out.row.granted ? "Granted" : "Revoked"} ${out.row.capability} module access`,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      userRole: user.role,
      companyId: user.companyId,
    });
    return res.status(200).json({ success: true, data: out.row });
  } catch (err) {
    return answer(res, err, "changing module access");
  }
}
