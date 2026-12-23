import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit-log-writer";
import { getOrCreateCompanySettings } from "@/utils/company-settings";
import { LEASE_MINIMUM_DESCRIPTION, LEASE_MINIMUM_UNIT, leaseMinimumFrom, LeaseMinimumError, validateLeaseMinimum } from "@/business/pm/lease-minimum/lease-minimum-rules";

/**
 * The Company's lease terms (brief 14 D; round 10 R10-D9 (a), D10): the minimum lease length, in
 * whole months only (brief 15 C, R10-R7 (a)): "the shortest lease, in whole months; rent is billed
 * monthly". The answer keeps `minimumLeaseUnit: "MONTHS"` and carries that description for the screen.
 * By pattern of AutomationSettingsController.ts (the same CompanySettings row, read with
 * getOrCreateCompanySettings, written with one update). Its own endpoint, so the automation
 * settings answer keeps its shape (ADR-018). It lives in the lease folder (pm) because it applies a
 * pm rule; src/controller/admin/setting/** is platform and may not read pm.
 */
const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = (req as any).user?.companyId;
  if (!companyId) {
    res.status(400).json({ success: false, error: "Company ID required" });
    return null;
  }
  return companyId;
};

function serializeLeaseTerms(settings: { minimumLeaseLength?: number | null }) {
  const minimum = leaseMinimumFrom(settings);
  return { minimumLeaseLength: minimum.months, minimumLeaseUnit: LEASE_MINIMUM_UNIT, description: LEASE_MINIMUM_DESCRIPTION };
}

/** GET /api/v1/admin/settings/lease-terms */
export const getLeaseTermsSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const settings = await getOrCreateCompanySettings(companyId);
    return res.status(200).json({ success: true, data: serializeLeaseTerms(settings) });
  } catch (error) {
    console.error("getLeaseTermsSettings", error);
    return res.status(500).json({ success: false, error: "Failed to fetch lease terms settings" });
  }
};

/** PUT /api/v1/admin/settings/lease-terms  { minimumLeaseLength, minimumLeaseUnit? ("MONTHS" only) } */
export const updateLeaseTermsSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const current = await getOrCreateCompanySettings(companyId);
    if (body.minimumLeaseLength === undefined && body.minimumLeaseUnit === undefined) {
      return res.status(400).json({ success: false, error: "No valid fields to update" });
    }
    const was = leaseMinimumFrom(current);
    let minimum;
    try {
      minimum = validateLeaseMinimum({
        length: body.minimumLeaseLength !== undefined ? body.minimumLeaseLength : was.months,
        unit: body.minimumLeaseUnit,
      });
    } catch (ruleErr) {
      if (ruleErr instanceof LeaseMinimumError) return res.status(400).json({ success: false, error: ruleErr.message });
      throw ruleErr;
    }
    const settings = await prisma.companySettings.update({
      where: { companyId },
      data: { minimumLeaseLength: minimum.months },
    });
    const user = (req as Request & { user?: { id?: string; name?: string; email?: string; role?: string } }).user;
    await createAuditLog({
      action: "UPDATE",
      entityType: "LEASE_TERMS",
      entityId: settings.id,
      oldData: { minimumLeaseLength: was.months, minimumLeaseUnit: LEASE_MINIMUM_UNIT },
      newData: { minimumLeaseLength: minimum.months, minimumLeaseUnit: LEASE_MINIMUM_UNIT },
      description: `Changed the minimum lease to ${minimum.months} month(s)`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: user?.id,
      userName: user?.name,
      userEmail: user?.email,
      userRole: user?.role,
      companyId,
    });
    return res.status(200).json({ success: true, data: serializeLeaseTerms(settings) });
  } catch (error) {
    console.error("updateLeaseTermsSettings", error);
    return res.status(500).json({ success: false, error: "Failed to update lease terms settings" });
  }
};
