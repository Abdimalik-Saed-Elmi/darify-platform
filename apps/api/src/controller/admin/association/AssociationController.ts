import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { AppError } from "@/utils/errors";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { AuditAction, AuditLogger, EntityType } from "@/lib/audit-logger";
import {
  amendAssociationDetails,
  changeMembership,
  createAssociation,
  listAssociations,
  periodOwnersForAssociation,
  previewQuotaSchedule,
  readAssociation,
} from "@/business/assoc/association.service";
import {
  asOfQuerySchema,
  associationCreateSchema,
  associationUpdateSchema,
  membershipChangeSchema,
  periodQuerySchema,
  quotaPreviewSchema,
} from "@/validation/admin/association/AssociationValidation";

/**
 * Association Management API (brief 8 B). Mounted under /admin/associations behind authenticate,
 * requireWritableCompany, authorize(ADMIN) and requireModule("assoc"): layers 1 (Module), 2
 * (role) and company scope come from the existing middleware; every query here is scoped to the
 * caller's Company (record scope).
 */

type AuthedRequest = Request & { user?: { id: string; email?: string; role?: string; name?: string; companyId?: string } };

function fail(res: Response, error: unknown, what: string) {
  if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, error: error.message });
  logger.error(`Error ${what}:`, error);
  return res.status(500).json({ success: false, error: `Failed to ${what}` });
}

const audit = (req: AuthedRequest, companyId: string, action: AuditAction, entityId: string, newData: unknown, description: string) =>
  new AuditLogger(req as never).log({ action, entityType: EntityType.ASSOCIATION, entityId, newData, description, metadata: { companyId } });

/** GET /associations?asOf= */
export const listAssociationsHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const q = asOfQuerySchema.safeParse(req.query);
    if (!q.success) return res.status(400).json({ success: false, error: q.error.flatten().fieldErrors });
    const data = await listAssociations(prisma, companyId, q.data.asOf ?? new Date());
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "list associations");
  }
};

/** POST /associations */
export const createAssociationHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = associationCreateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const body = parsed.data;
    const created = await prisma.$transaction((tx) => createAssociation(tx, { ...body, quotas: body.quotas ?? [], companyId, byUserId: req.user?.id ?? null }));
    const data = await readAssociation(prisma, companyId, created.id, body.effectiveFrom);
    await audit(req, companyId, AuditAction.CREATE, created.id, body, `Created association ${body.name}`);
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "create association");
  }
};

/** GET /associations/:associationId?asOf= */
export const getAssociationHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const q = asOfQuerySchema.safeParse(req.query);
    if (!q.success) return res.status(400).json({ success: false, error: q.error.flatten().fieldErrors });
    const data = await readAssociation(prisma, companyId, req.params.associationId, q.data.asOf ?? new Date());
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "read association");
  }
};

/** PATCH /associations/:associationId (name, property, period apportionment, money account) */
export const updateAssociationHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = associationUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten() });
    const id = req.params.associationId;
    await prisma.$transaction((tx) => amendAssociationDetails(tx, companyId, id, parsed.data));
    const data = await readAssociation(prisma, companyId, id, new Date());
    await audit(req, companyId, AuditAction.UPDATE, id, parsed.data, `Amended association ${data.name}`);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "amend association");
  }
};

/** POST /associations/:associationId/membership (attach, detach, new quota schedule) */
export const changeMembershipHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = membershipChangeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const id = req.params.associationId;
    const { version } = await prisma.$transaction((tx) => changeMembership(tx, { ...parsed.data, quotas: parsed.data.quotas ?? [], companyId, associationId: id, byUserId: req.user?.id ?? null }));
    const data = await readAssociation(prisma, companyId, id, parsed.data.effectiveFrom);
    await audit(req, companyId, AuditAction.UPDATE, id, { ...parsed.data, version }, `Changed units and quotas of association ${data.name} (schedule ${version})`);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "change association units and quotas");
  }
};

/**
 * POST /associations/quota-preview (the quota tool, stage one): the schedule a basis would give, and
 * EVERY Unit that would take one of the points rounding leaves over (with the rule and its tie-break,
 * unit number ascending, as a code and as a sentence), BEFORE anybody saves. Computes and reads;
 * writes nothing, so there is no transaction and no audit row.
 */
export const quotaPreviewHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = quotaPreviewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const data = await previewQuotaSchedule(prisma, { ...parsed.data, companyId });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "preview the quota schedule");
  }
};

/** GET /associations/:associationId/period-owners?periodStart=&periodEnd= (both days inclusive) */
export const periodOwnersHandler = async (req: AuthedRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const q = periodQuerySchema.safeParse(req.query);
    if (!q.success) return res.status(400).json({ success: false, error: q.error.flatten() });
    const data = await periodOwnersForAssociation(prisma, companyId, req.params.associationId, { start: q.data.periodStart, end: q.data.periodEnd });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "compute period owners");
  }
};
