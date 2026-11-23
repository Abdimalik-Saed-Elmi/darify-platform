import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { BuildingNotFoundError, BuildingRoleRuleError } from "@/areas/core/building-role.service";
import { UnitNotFoundError, UnitRoleRuleError } from "@/areas/core/unit-role.service";
import {
  attachPmBuilding,
  changePmBuildingOwner,
  changePmBuildingStart,
  changePmBuildingUnits,
  documentsStrandedByPmStartChange,
  endPmBuilding,
  PmBuildingAttachmentError,
  PmBuildingAttachmentForbiddenError,
  preparePmBuildingStartChange,
  readPmBuildingPeriods,
} from "@/areas/pm/building-attachment.service";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "@/services/books/posting-failure.service";
import { OBJECT_ID, pmBuildingAttachSchema, pmBuildingEndSchema, pmBuildingOwnerSchema, pmBuildingStartSchema, pmBuildingUnitsSchema } from "@/areas/pm/building-attachment.validation";
import { BuildingOwnerForbiddenError, BuildingOwnerRuleError } from "@/areas/core/building-owner";
import { resolveBuildingOwner } from "@/areas/core/building-owner.service";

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
  // The owner's own refusals (the owner is required, not found, unchanged, back-dated): the service's
  // sentence and code, unchanged, as the attachment's own refusals are.
  if (e instanceof BuildingOwnerForbiddenError) return res.status(e.statusCode).json({ success: false, error: e.message, code: e.code });
  if (e instanceof BuildingOwnerRuleError) return res.status(e.statusCode).json({ success: false, error: e.message, code: e.code, details: e.details });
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

/** Who is asking, in the shape the core owner rules take (the same actor `changePmBuildingStart` uses). */
const actorOf = (req: Request, companyId: string) => {
  const u = who(req);
  return { userId: u.id ?? "", role: u.role ?? "", companyId, name: u.name ?? null };
};

/**
 * The owner the body named, resolved and checked before any transaction opens. The Company's name is
 * read here and handed in, because core may not read platform's Company (ADR-019) and
 * "This company owns it" needs it on the day the Company's own Person is first recorded.
 */
async function resolveOwnerForBuilding(req: Request, companyId: string, buildingId: string, choice: { ownerPersonId?: string; companyOwnsIt?: true }) {
  const company = await prisma.company.findFirst({ where: { id: companyId }, select: { name: true } });
  const out = await resolveBuildingOwner(prisma, {
    companyId,
    buildingId,
    kind: "PM_BUILDING_ATTACHMENT",
    actor: actorOf(req, companyId),
    // The CHOICE IS THE PARSED BODY's, never `req.body` read again: the schema is what says an owner
    // id looks like an id, and a handler that re-read the raw body would make that field decorative.
    choice: { ownerPersonId: choice.ownerPersonId ?? null, companyOwnsIt: choice.companyOwnsIt === true },
    companyName: company?.name ?? null,
  });
  return out.owner;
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
    // The owner BEFORE the transaction (the owner's point 2 and point 4): required, this Company's and
    // live, and "This company owns it" may have to CREATE the Company's own Person - which must not
    // happen inside a transaction (person.service.ts's note on `ensureCompanySelfPerson`). Inside the
    // transaction it is then a read, and `attachPmBuilding` refuses again on the id it is handed.
    const owner = await resolveOwnerForBuilding(req, companyId, buildingId, parsed.data);
    const result = await prisma.$transaction(
      (tx) => attachPmBuilding(tx, { companyId, buildingId, effectiveFrom: parsed.data.effectiveFrom, unitIds: parsed.data.unitIds, byUserId: who(req).id, owner: { ownerPersonId: owner.ownerPersonId, actor: actorOf(req, companyId) } }),
      TX,
    );
    await audit(req, companyId, "CREATE", result.attachment.id, result, `Building brought into Property Management with ${result.unitCount} unit${result.unitCount === 1 ? "" : "s"}, owned by ${owner.name ?? "the person on record"}`);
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
    const result = await prisma.$transaction((tx) => endPmBuilding(tx, { companyId, buildingId, effectiveTo: parsed.data.effectiveTo, byUserId: who(req).id, actor: actorOf(req, companyId) }), TX);
    await audit(req, companyId, "UPDATE", result.attachment.id, result, "Building's period in Property Management ended");
    return res.status(200).json({ success: true, data: result });
  } catch (e) {
    return fail(res, e, "end the building's period in Property Management");
  }
};

/**
 * POST /pm/buildings/:buildingId/attachment/owner (the owner's ruling of 18 November 2026, 21:10
 * point 5): change who owns the building, from a day. The period on record closes on that day and a
 * new one opens on it - nothing is edited and nothing is deleted, so who owned it last March is still
 * answerable. The audit row carries the owner it was and the owner it is.
 *
 * It changes a RECORD, not a tenancy: no Lease, Mandate, Invoice or money row is touched. A Unit
 * changing hands is the handover, which has its own rules and its own refusals.
 */
export const changePmBuildingOwnerHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const buildingId = buildingIdOrRespond(req, res);
    if (!buildingId) return;
    const parsed = pmBuildingOwnerSchema.safeParse(req.body ?? {});
    if (!parsed.success) return badRequest(res, parsed.error.flatten().fieldErrors);
    const owner = await resolveOwnerForBuilding(req, companyId, buildingId, parsed.data);
    const result = await prisma.$transaction(
      (tx) => changePmBuildingOwner(tx, { companyId, buildingId, ownerPersonId: owner.ownerPersonId, effectiveFrom: parsed.data.effectiveFrom, actor: actorOf(req, companyId) }),
      TX,
    );
    await audit(
      req,
      companyId,
      "UPDATE",
      result.opened.id,
      { closed: result.closed, opened: result.opened, ownerName: owner.name },
      `Building's owner in Property Management changed to ${owner.name ?? "the person on record"} from ${result.opened.effectiveFrom.toISOString().slice(0, 10)}`,
    );
    return res.status(200).json({ success: true, data: result });
  } catch (e) {
    if (isWriteConflict(e)) {
      return res.status(409).json({ success: false, error: "Someone else changed this building's owner at the same moment. Nothing was changed. Reload and try again.", code: "CONCURRENT_CHANGE" });
    }
    return fail(res, e, "change the building's owner in Property Management");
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
 * already raised stands on the days it would close, naming it.
 *
 * The record (ledger review F2). The Unit Events are written by the service inside the transaction.
 * The audit row is written INSIDE the same transaction too, not after it as on the older routes of
 * this file: marked as a CORRECTION (its action), with the old start in `oldData` and who, from, to
 * and why in `metadata`. If it cannot be written the change is not made, so a committed change never
 * answers 500 for want of its audit row.
 *
 * After the commit (ledger review F3), for a LATER start, the closed days are read once more. A
 * document raised at the same moment by a writer that shares no guard with this change is reported
 * through the Company's alarm (`PostingFailure`, never throws) and as a `warnings` entry in the
 * answer. The change stands: it is already committed.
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
    const { closed, ...data } = await prisma.$transaction(async (tx) => {
      const result = await changePmBuildingStart(tx, input);
      const from = result.previousEffectiveFrom.toISOString();
      const to = result.effectiveFrom.toISOString();
      await tx.auditLog.create({
        data: {
          action: "CORRECTION",
          entityType: "PM_BUILDING_ATTACHMENT",
          entityId: result.attachment.id,
          oldData: { effectiveFrom: from },
          newData: JSON.parse(JSON.stringify({ ...result, closed: undefined })),
          description: `Correction: the start of the building's period in Property Management changed from ${from.slice(0, 10)} to ${to.slice(0, 10)} (${result.moved.length} unit${result.moved.length === 1 ? "" : "s"} moved with it). Reason: ${result.reason}`,
          metadata: { correction: true, field: "effectiveFrom", from, to, reason: result.reason, direction: result.direction, movedUnitIds: result.moved, recordedOnUnitIds: result.recordedOn },
          userId: u.id,
          userEmail: u.email,
          userRole: u.role,
          userName: u.name,
          companyId,
        },
      });
      return result;
    }, TX);

    // Ledger review F3: the change is committed. Read the closed days once more; nothing below may fail the answer.
    const warnings: Array<{ code: string; message: string; count?: number; documents?: unknown[] }> = [];
    if (closed.length) {
      const alarm = { companyId, operation: POSTING_FAILURE_OPERATION.PM_START_CHANGE_STRANDED_DOCUMENTS, sourceType: "PM_BUILDING_ATTACHMENT", sourceId: data.attachment.id };
      try {
        const stranded = await documentsStrandedByPmStartChange(prisma, { companyId, buildingId, closed });
        if (stranded.length) {
          const message =
            `The start date was changed, but ${stranded.length === 1 ? "a document was" : `${stranded.length} documents were`} raised at the same moment on days that are no longer in Property Management: ` +
            `${stranded.slice(0, 5).map((d) => d.label).join(", ")}${stranded.length > 5 ? ` and ${stranded.length - 5} more` : ""}. Cancel or reverse ${stranded.length === 1 ? "it" : "them"}.`;
          await raisePostingFailure({ ...alarm, error: Object.assign(new Error(message), { name: "DOCUMENTS_STRANDED" }) });
          warnings.push({ code: "DOCUMENTS_STRANDED", message, count: stranded.length, documents: stranded.slice(0, 50) });
        }
      } catch (recheckError) {
        const message = "The start date was changed, but the days it closed could not be read again for documents raised at the same moment. Check those days by hand.";
        await raisePostingFailure({ ...alarm, error: Object.assign(new Error(`${message} (${recheckError instanceof Error ? recheckError.message : String(recheckError)})`), { name: "RECHECK_FAILED" }) });
        warnings.push({ code: "STRANDING_RECHECK_FAILED", message });
      }
    }
    return res.status(200).json({ success: true, data: { ...data, warnings } });
  } catch (e) {
    if (e instanceof PmBuildingAttachmentForbiddenError) return res.status(e.statusCode).json({ success: false, error: e.message, code: e.code });
    if (isWriteConflict(e)) {
      return res.status(409).json({ success: false, error: "Someone else changed this building or one of its units at the same moment. Nothing was changed. Reload and try again.", code: "CONCURRENT_CHANGE" });
    }
    return fail(res, e, "change the start date of the building's period in Property Management");
  }
};
