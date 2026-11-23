import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { AppError } from "@/utils/errors";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { AuditAction, AuditLogger, EntityType } from "@/lib/audit-logger";
import { BuildingNotFoundError } from "@/areas/core/building-role.service";
import { BuildingRoleRuleError, openPeriod } from "@/areas/core/building-roles";
import { BuildingOwnerForbiddenError, BuildingOwnerRuleError } from "@/areas/core/building-owner";
import { resolveBuildingOwner } from "@/areas/core/building-owner.service";
import {
  attachAssocBuilding,
  BuildingAttachmentError,
  changeCommittee,
  changeSharedParts,
  endAssocBuilding,
  listAssocBuildingAttachmentPeriods,
  readAssocBuildingPeriods,
  readAssocBuildingPeriodsOfAssociation,
  updateAssocBuildingAttachment,
} from "@/areas/assoc/building-attachment.service";
import {
  attachAssocBuildingSchema,
  changeCommitteeSchema,
  changeSharedPartsSchema,
  endAssocBuildingSchema,
  updateAssocBuildingAttachmentSchema,
} from "@/validation/admin/association/BuildingAttachmentValidation";

/**
 * The association building-attachment API (Brief 16 item 4; BRIEF-16-contracts.md 3.2), beside the
 * Association routes and behind the same gate (`requireModule("assoc")`). Zod, then
 * `prisma.$transaction` around the service call, then the audit row after it (as AssociationController).
 * Every refusal answers `{ success: false, error, code, details? }`.
 */

type AuthedRequest = Request & { user?: { id: string; email?: string; role?: string; name?: string; companyId?: string } };

const defaultCode = (status: number) => (status === 404 ? "NOT_FOUND" : status === 409 ? "CONFLICT" : status === 403 ? "FORBIDDEN" : "VALIDATION_FAILED");

function fail(res: Response, error: unknown, what: string) {
  if (error instanceof BuildingAttachmentError) {
    return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code, ...(error.details !== undefined ? { details: error.details } : {}) });
  }
  if (error instanceof BuildingRoleRuleError) return res.status(409).json({ success: false, error: error.message, code: error.code });
  // The head owner's refusals, core's own (building-owner.ts): 409 OWNER_REQUIRED / OWNER_AMBIGUOUS /
  // OWNER_NOT_FOUND with the facts in `details`, and 403 NOT_COMPANY_ADMIN. Neither is an AppError, so
  // without these two lines a form that named nobody would have been answered 500.
  if (error instanceof BuildingOwnerRuleError) return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code, details: error.details });
  if (error instanceof BuildingOwnerForbiddenError) return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
  if (error instanceof BuildingNotFoundError) return res.status(404).json({ success: false, error: error.message, code: "BUILDING_NOT_FOUND" });
  if (error instanceof AppError) {
    // changeMembership's own refusals (quotas, forward-only, unit already in an Association) keep their sentence.
    const code = /^Participation Quotas refused/.test(error.message) ? "QUOTAS_REFUSED" : defaultCode(error.statusCode);
    return res.status(error.statusCode).json({ success: false, error: error.message, code });
  }
  logger.error(`Error ${what}:`, error);
  return res.status(500).json({ success: false, error: `Failed to ${what}`, code: "INTERNAL_ERROR" });
}

const invalid = (res: Response, error: unknown) => res.status(400).json({ success: false, error: error, code: "VALIDATION_FAILED" });

/** `oldData` is the before-image of a row amended in place (ledger review F3); left out where a write only adds. */
const audit = (req: AuthedRequest, companyId: string, action: AuditAction, entityId: string, newData: unknown, description: string, oldData?: unknown) =>
  new AuditLogger(req as never).log({ action, entityType: EntityType.ASSOC_BUILDING_ATTACHMENT, entityId, ...(oldData === undefined ? {} : { oldData }), newData, description, metadata: { companyId } });

/** Who is asking, in the shape the core owner rules take. */
const actorOf = (req: AuthedRequest, companyId: string) => ({ userId: req.user?.id ?? "", role: req.user?.role ?? "", companyId, name: req.user?.name ?? null });

/**
 * The HEAD OWNER the body named, resolved before any transaction opens (the owner's ruling of
 * 23 November 2026, 17:00 section 2; the shape is sales' `resolveSellerForBuilding`). "This company
 * owns it" may have to CREATE the Company's own Person, which must not happen inside a transaction
 * (person.service.ts's note on `ensureCompanySelfPerson`); inside it the service's own check is then
 * a read. The Company's name is read here because core may not read platform's Company (ADR-019).
 */
async function resolveHeadOwnerForBuilding(req: AuthedRequest, companyId: string, buildingId: string, choice: { ownerPersonId?: string; companyOwnsIt?: true }) {
  const company = await prisma.company.findFirst({ where: { id: companyId }, select: { name: true } });
  const out = await resolveBuildingOwner(prisma, {
    companyId,
    buildingId,
    kind: "ASSOC_BUILDING_ATTACHMENT",
    actor: actorOf(req, companyId),
    // The parsed body's, never `req.body` read again: the schema is what says an id looks like an id.
    choice: { ownerPersonId: choice.ownerPersonId ?? null, companyOwnsIt: choice.companyOwnsIt === true },
    companyName: company?.name ?? null,
  });
  return out.owner;
}

const periodById = async (companyId: string, buildingId: string, id: string) => (await readAssocBuildingPeriods(prisma, companyId, buildingId)).find((p) => p.id === id) ?? null;

/** GET /associations/buildings/:buildingId/attachments */
export const listBuildingAttachmentsHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const periods = await readAssocBuildingPeriods(prisma, companyId, req.params.buildingId);
    return res.status(200).json({ success: true, data: { periods } });
  } catch (error) {
    return fail(res, error, "read the building's association periods");
  }
};

/** GET /associations/:associationId/building-attachments */
export const listAssociationBuildingAttachmentsHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const periods = await readAssocBuildingPeriodsOfAssociation(prisma, companyId, req.params.associationId);
    return res.status(200).json({ success: true, data: { periods } });
  } catch (error) {
    return fail(res, error, "read the association's building periods");
  }
};

/** POST /associations/buildings/:buildingId/attachment (the tick) */
export const attachBuildingHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = attachAssocBuildingSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.flatten());
    const buildingId = req.params.buildingId;
    // The two owner keys are the controller's to read: the service takes the one id they resolve to.
    const { ownerPersonId, companyOwnsIt, ...fields } = parsed.data;
    const headOwner = await resolveHeadOwnerForBuilding(req, companyId, buildingId, { ownerPersonId, companyOwnsIt });
    const done = await prisma.$transaction((tx) =>
      attachAssocBuilding(tx, { ...fields, companyId, buildingId, ownerPersonId: headOwner.ownerPersonId, actor: actorOf(req, companyId), byUserId: req.user?.id ?? null }),
    );
    const data = await periodById(companyId, buildingId, done.attachmentId);
    await audit(
      req,
      companyId,
      AuditAction.CREATE,
      done.attachmentId,
      { ...req.body, associationId: done.associationId, ownerPersonId: headOwner.ownerPersonId, headOwnerName: headOwner.name },
      `Attached building to association ${data?.associationName ?? done.associationId}, head owner ${headOwner.name ?? "the person on record"}`,
    );
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "attach the building to an association");
  }
};

/** PATCH /associations/buildings/:buildingId/attachment (bylaws, voting rule, quorum, founding date) */
export const updateBuildingAttachmentHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = updateAssocBuildingAttachmentSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.flatten());
    const buildingId = req.params.buildingId;
    // Ledger review F3: the row is amended in place, so the row as it was is read in the same
    // transaction and kept in the audit row as the before-image.
    const { before, row } = await prisma.$transaction(async (tx) => {
      const before = openPeriod(await listAssocBuildingAttachmentPeriods(tx, companyId, buildingId));
      return { before, row: await updateAssocBuildingAttachment(tx, { ...parsed.data, companyId, buildingId }) };
    });
    const data = await periodById(companyId, buildingId, row.id);
    await audit(req, companyId, AuditAction.UPDATE, row.id, req.body, "Amended the building's association attachment", before ?? undefined);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "amend the building's association attachment");
  }
};

/** POST /associations/buildings/:buildingId/attachment/shared-parts */
export const changeSharedPartsHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = changeSharedPartsSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.flatten());
    const buildingId = req.params.buildingId;
    const row = await prisma.$transaction((tx) => changeSharedParts(tx, { ...parsed.data, companyId, buildingId, byUserId: req.user?.id ?? null }));
    const data = await periodById(companyId, buildingId, row.id);
    await audit(req, companyId, AuditAction.UPDATE, row.id, { sharedParts: req.body }, "Changed the shared parts of the building's association attachment");
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "change the building's shared parts");
  }
};

/** POST /associations/buildings/:buildingId/attachment/committee */
export const changeCommitteeHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = changeCommitteeSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.flatten());
    const buildingId = req.params.buildingId;
    const row = await prisma.$transaction((tx) => changeCommittee(tx, { ...parsed.data, companyId, buildingId, byUserId: req.user?.id ?? null }));
    const data = await periodById(companyId, buildingId, row.id);
    await audit(req, companyId, AuditAction.UPDATE, row.id, { committee: req.body }, "Changed the committee of the building's association attachment");
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "change the building's committee");
  }
};

/** POST /associations/buildings/:buildingId/attachment/end { effectiveTo } */
export const endBuildingAttachmentHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = endAssocBuildingSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.flatten());
    const buildingId = req.params.buildingId;
    const done = await prisma.$transaction((tx) => endAssocBuilding(tx, { ...parsed.data, companyId, buildingId, byUserId: req.user?.id ?? null }));
    const data = await periodById(companyId, buildingId, done.attachmentId);
    await audit(req, companyId, AuditAction.UPDATE, done.attachmentId, { ...req.body, detachedUnitIds: done.detachedUnitIds }, "Ended the building's association attachment");
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "end the building's association attachment");
  }
};
