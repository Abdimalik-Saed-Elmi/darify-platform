import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { BuildingNotFoundError, BuildingRoleRuleError } from "@/areas/core/building-role.service";
import { UnitNotFoundError, UnitRoleRuleError } from "@/areas/core/unit-role.service";
import { attachPmBuilding, changePmBuildingUnits, endPmBuilding, PmBuildingAttachmentError, readPmBuildingPeriods } from "@/areas/pm/building-attachment.service";
import { OBJECT_ID, pmBuildingAttachSchema, pmBuildingEndSchema, pmBuildingUnitsSchema } from "@/areas/pm/building-attachment.validation";

/**
 * HTTP handlers of Property Management's building attachment (Brief 16 item 4;
 * BRIEF-16-contracts.md section 3.3), in the pattern of the sales inventory-item handlers
 * (src/areas/sales/sales.controller.ts): company from the token, zod bodies, `prisma.$transaction`
 * here, the audit row AFTER the transaction, `{ success, data }` answers, and every refusal with a
 * `code`.
 *
 * Property Management is not a switched Module (ADR-027), so there is no module gate: the admin
 * router's chain (authenticate, writable Company, ADMIN) applies, as on PM's reservations. The
 * Company scope is checked again in the service (`assertBuilding`, and every unit id against the
 * Building), so a job or an import calling the service is held to the same rules.
 *
 * Nothing here writes a Mandate, a Lease, a fee setting or a staff assignment.
 */

type Who = { id?: string; email?: string; role?: string; name?: string };
const who = (req: Request): Who => ((req as Request & { user?: Who }).user ?? {});

/** A bulk action over a Building's Units writes a row and a Unit Event per Unit: Prisma's 5 s default is too short. */
const TX = { maxWait: 10_000, timeout: 30_000 };

function fail(res: Response, e: unknown, what: string) {
  if (e instanceof BuildingNotFoundError) return res.status(404).json({ success: false, error: e.message, code: "BUILDING_NOT_FOUND" });
  if (e instanceof UnitNotFoundError) return res.status(404).json({ success: false, error: e.message, code: "UNIT_NOT_FOUND" });
  if (e instanceof PmBuildingAttachmentError) return res.status(e.statusCode).json({ success: false, error: e.message, code: e.code, details: e.details });
  if (e instanceof BuildingRoleRuleError || e instanceof UnitRoleRuleError) return res.status(409).json({ success: false, error: e.message, code: e.code });
  // A rule of the books read on the way (an unconverted Books Start Date): the user's to fix, with its own sentence.
  const status = (e as { statusCode?: unknown } | null)?.statusCode;
  if (e instanceof Error && typeof status === "number" && status >= 400 && status < 500) return res.status(status).json({ success: false, error: e.message, code: "PM_RULE_REFUSED" });
  logger.error(`Error ${what}:`, e);
  return res.status(500).json({ success: false, error: `Failed to ${what}`, code: "INTERNAL_ERROR" });
}

const badRequest = (res: Response, error: unknown) => res.status(400).json({ success: false, error, code: "VALIDATION_FAILED" });

/** The Building id of the path, or a 404 answered: an id that is not an id is a Building that does not exist. */
function buildingIdOrRespond(req: Request, res: Response): string | null {
  const id = req.params.buildingId;
  if (typeof id === "string" && OBJECT_ID.test(id)) return id;
  res.status(404).json({ success: false, error: "Building not found", code: "BUILDING_NOT_FOUND" });
  return null;
}

async function audit(req: Request, companyId: string, action: string, entityId: string, newData: unknown, description: string) {
  const u = who(req);
  await createAuditLog({ action, entityType: "PM_BUILDING_ATTACHMENT", entityId, newData, description, userId: u.id, userEmail: u.email, userRole: u.role, userName: u.name, companyId });
}

/** GET /pm/buildings/:buildingId/attachments: every period, closed ones included. */
export const listPmBuildingAttachments = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const buildingId = buildingIdOrRespond(req, res);
    if (!buildingId) return;
    return res.status(200).json({ success: true, data: { periods: await readPmBuildingPeriods(prisma, companyId, buildingId) } });
  } catch (e) {
    return fail(res, e, "list the building's periods in Property Management");
  }
};

/** POST /pm/buildings/:buildingId/attachment */
export const attachPmBuildingHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const buildingId = buildingIdOrRespond(req, res);
    if (!buildingId) return;
    const parsed = pmBuildingAttachSchema.safeParse(req.body ?? {});
    if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
    const result = await prisma.$transaction((tx) => attachPmBuilding(tx, { companyId, buildingId, effectiveFrom: parsed.data.effectiveFrom, unitIds: parsed.data.unitIds, byUserId: who(req).id }), TX);
    await audit(req, companyId, "CREATE", result.attachment.id, result, `Building brought into Property Management with ${result.unitCount} unit${result.unitCount === 1 ? "" : "s"}`);
    return res.status(201).json({ success: true, data: result });
  } catch (e) {
    return fail(res, e, "bring the building into Property Management");
  }
};

/** POST /pm/buildings/:buildingId/attachment/units */
export const changePmBuildingUnitsHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const buildingId = buildingIdOrRespond(req, res);
    if (!buildingId) return;
    const parsed = pmBuildingUnitsSchema.safeParse(req.body ?? {});
    if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
    const result = await prisma.$transaction(
      (tx) => changePmBuildingUnits(tx, { companyId, buildingId, effectiveFrom: parsed.data.effectiveFrom, attach: parsed.data.attach, detach: parsed.data.detach, byUserId: who(req).id }),
      TX,
    );
    await audit(req, companyId, "UPDATE", result.attachment.id, result, `Units of the building changed in Property Management: ${result.attached.length} added, ${result.detached.length} taken out`);
    return res.status(200).json({ success: true, data: result });
  } catch (e) {
    return fail(res, e, "change the building's units in Property Management");
  }
};

/** POST /pm/buildings/:buildingId/attachment/end */
export const endPmBuildingHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const buildingId = buildingIdOrRespond(req, res);
    if (!buildingId) return;
    const parsed = pmBuildingEndSchema.safeParse(req.body ?? {});
    if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
    const result = await prisma.$transaction((tx) => endPmBuilding(tx, { companyId, buildingId, effectiveTo: parsed.data.effectiveTo, byUserId: who(req).id }), TX);
    await audit(req, companyId, "UPDATE", result.attachment.id, result, "Building's period in Property Management ended");
    return res.status(200).json({ success: true, data: result });
  } catch (e) {
    return fail(res, e, "end the building's period in Property Management");
  }
};
