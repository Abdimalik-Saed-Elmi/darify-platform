import type { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/lib/audit-log-writer";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { assertUnitInCompany } from "@/utils/unit-access";
import { handOverUnit, HandoverRefused, type HandoverPorts } from "@/areas/core/unit-handover";
import { OwnershipTransferRefused } from "@/areas/core/ownership.service";
import { UnitRoleRuleError } from "@/areas/core/unit-roles";
import { AppError } from "@/utils/errors";
import { readUnitHistory } from "@/areas/core/unit-history.service";
import { unitHandoverSchema } from "@/validation/admin/unit/UnitHandoverValidation";

/**
 * The unit handover and the Unit's role history over HTTP (brief 8 section I). Core: this file
 * imports no Module. The handover's Module ports are handed in by the composition root
 * (src/routes/admin/unit/UnitHandover.Routes.ts), the only place pm, assoc and sales meet.
 */

interface Request extends ExpressRequest {
  user?: { id: string; email: string; role: string; companyId?: string; name?: string };
}

/** Mongo transactions default to 5 s in Prisma; a handover writes a handful of rows and events. */
const TX = { maxWait: 10_000, timeout: 30_000 };

/** POST /units/:unitId/handover */
export function makeUnitHandoverHandler(ports: HandoverPorts) {
  return async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const { unitId } = req.params;
      const parsed = unitHandoverSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
      const unit = await assertUnitInCompany(unitId, companyId);
      if (!unit) return res.status(404).json({ success: false, error: "Unit not found" });

      const body = parsed.data;
      // The Company's zone decides which day is "today" for the transfer date (R9-32c). Read here, in
      // the composition root, because core may not read platform's Company.
      const company = await prisma.company.findFirst({ where: { id: companyId, isDeleted: false }, select: { timezone: true } });
      const result = await prisma.$transaction(
        (tx) =>
          handOverUnit(tx, ports, {
            companyId,
            unitId,
            saleRef: body.saleRef,
            to: body.to,
            target: { associationId: body.associationId, quotas: body.quotas },
            transferDate: body.transferDate,
            buyers: body.buyers,
            residualShareHolder: body.residualShareHolder ?? null,
            timeZone: company?.timezone,
          }),
        TX,
      );

      await createAuditLog({
        action: "UPDATE",
        entityType: "UNIT",
        entityId: unitId,
        newData: result,
        description: `Handed over unit ${unitId} from sales to ${body.to} on ${result.transferDate.slice(0, 10)}`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId,
      });
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      if (error instanceof HandoverRefused || error instanceof OwnershipTransferRefused) {
        return res.status(error.statusCode).json({ success: false, code: error.code, error: error.message, details: error.details });
      }
      // The Modules' own rules refuse the same way: F's role rules, B's membership and quota checks.
      if (error instanceof UnitRoleRuleError) return res.status(409).json({ success: false, code: error.code, error: error.message });
      if (error instanceof AppError && error.statusCode < 500) return res.status(error.statusCode).json({ success: false, error: error.message });
      logger.error("Error handing over unit:", error);
      return res.status(500).json({ success: false, error: "Failed to hand over the unit" });
    }
  };
}

/** GET /units/:unitId/history: the Unit's whole history across the three lines, in one read. */
export const getUnitHistory = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const { unitId } = req.params;
    const unit = await assertUnitInCompany(unitId, companyId);
    if (!unit) return res.status(404).json({ success: false, error: "Unit not found" });
    const data = await readUnitHistory(prisma, { companyId, unitId });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error reading unit history:", error);
    return res.status(500).json({ success: false, error: "Failed to read the unit history" });
  }
};
