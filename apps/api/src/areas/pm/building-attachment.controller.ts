import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { BuildingNotFoundError, BuildingRoleRuleError } from "@/areas/core/building-role.service";
import { UnitNotFoundError, UnitRoleRuleError } from "@/areas/core/unit-role.service";
import {
  attachPmBuilding,
  changePmBuildingStart,
  changePmBuildingUnits,
  endPmBuilding,
  PmBuildingAttachmentError,
  PmBuildingAttachmentForbiddenError,
  preparePmBuildingStartChange,
  readPmBuildingPeriods,
} from "@/areas/pm/building-attachment.service";
import { OBJECT_ID, pmBuildingAttachSchema, pmBuildingEndSchema, pmBuildingStartSchema, pmBuildingUnitsSchema } from "@/areas/pm/building-attachment.validation";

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

/** A write conflict with another transaction (Prisma P2034, MongoDB's WriteConflict), or the letting guard's own. */
const isWriteConflict = (e: unknown): boolean => {
  if (!e || typeof e !== "object") return false;
  const err = e as { code?: unknown; message?: unknown };
  return err.code === "P2034" || (typeof err.message === "string" && /write conflict|WriteConflict|TransientTransactionError/i.test(err.message));
};

/**
 * POST /pm/buildings/:buildingId/attachment/start (Brief 19; the owner's ruling of 13 November 2026,
 * "CHANGE START DATE"): put right the start of the Building's open period, with a reason. The rules
 * are the service's (`changePmBuildingStart`): earlier is allowed, later is refused while anything
 * already raised stands on the days it would close, naming it. The audit row is marked as a
 * CORRECTION (its action), with the old start in `oldData` and who, from, to and why in `metadata`;
 * the Unit Events are written by the service inside the transaction.
 */
export const changePmBuildingStartHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const buildingId = buildingIdOrRespond(req, res);
    if (!buildingId) return;
    const parsed = pmBuildingStartSchema.safeParse(req.body ?? {});
    if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
    const u = who(req);
    const input = {
      companyId,
      buildingId,
      effectiveFrom: parsed.data.effectiveFrom,
      reason: parsed.data.reason,
      actor: { userId: u.id ?? "", role: u.role ?? "", companyId, name: u.name ?? null },
    };
    // Outside the transaction: the refusals that need no document read, and the Units' letting guards.
    await preparePmBuildingStartChange(prisma, input);
    const result = await prisma.$transaction((tx) => changePmBuildingStart(tx, input), TX);
    const from = result.previousEffectiveFrom.toISOString();
    const to = result.effectiveFrom.toISOString();
    await createAuditLog({
      action: "CORRECTION",
      entityType: "PM_BUILDING_ATTACHMENT",
      entityId: result.attachment.id,
      oldData: { effectiveFrom: from },
      newData: result,
      description: `Correction: the start of the building's period in Property Management changed from ${from.slice(0, 10)} to ${to.slice(0, 10)} (${result.moved.length} unit${result.moved.length === 1 ? "" : "s"} moved with it). Reason: ${result.reason}`,
      metadata: { correction: true, field: "effectiveFrom", from, to, reason: result.reason, direction: result.direction, movedUnitIds: result.moved },
      userId: u.id,
      userEmail: u.email,
      userRole: u.role,
      userName: u.name,
      companyId,
    });
    return res.status(200).json({ success: true, data: result });
  } catch (e) {
    if (e instanceof PmBuildingAttachmentForbiddenError) return res.status(e.statusCode).json({ success: false, error: e.message, code: e.code });
    if (isWriteConflict(e)) {
      return res.status(409).json({ success: false, error: "Someone else changed this building or one of its units at the same moment. Nothing was changed. Reload and try again.", code: "CONCURRENT_CHANGE" });
    }
    return fail(res, e, "change the start date of the building's period in Property Management");
  }
};
