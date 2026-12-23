import { Request as ExpressRequest, Response } from "express";
import logger from "@/utils/logger";
import { AppError } from "@/utils/errors";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { denyIfManagerBuildingDenied } from "@/utils/manager-scope";
import { assertUnitInCompany } from "@/utils/unit-access";
import {
  issueReservationLink,
  listReservationLinks,
  ReservationLinkChanged,
  ReservationLinkChannelOff,
  ReservationLinkNotSent,
  ReservationLinkUrlNotSet,
  revokeReservationLink,
} from "@/business/pm/reservation/reservation-link.service";
import { ReservationRuleError } from "@/business/pm/reservation/reservation-rules";
import { pmRecordScope } from "@/business/pm/record-scope";
import { UnitNotInPropertyManagementError } from "@/business/pm/pm-unit-scope";
import { AccessRefused, accessRefusalBody } from "@/platform/access/access-refusal";

/**
 * The staff end of the named-link reservation offer (the owner, 18 November 2026, 15:25 section 1):
 *
 *   POST /admin/units/:unitId/reservations/links          issue a link for the Unit and send it
 *   GET  /admin/units/:unitId/reservations/links          the Unit's links
 *   POST /admin/reservations/links/:linkId/revoke         withdraw one
 *
 * By pattern of ReservationController.ts, which it sits beside and whose mounts it shares (so the
 * Property Management write gate, `requirePmForWrites`, already covers both writes): the Company from
 * the token, `{ success, data }` answers, an audit row per write, the manager's Building scope at the
 * route AND pm's record scope in the service.
 *
 * The token never passes through here. It is made in the service, put in the message, and not
 * answered to staff, audited, or logged.
 */
interface Request extends ExpressRequest {
  user?: { id: string; email: string; role: string; companyId?: string; name?: string; buildingIds?: string[] };
}

function respondError(res: Response, error: unknown, what: string) {
  // A channel that is off is refused by name, with its code, so the screen can say which one.
  if (error instanceof ReservationLinkChannelOff) return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code, channel: error.channel });
  if (error instanceof ReservationLinkNotSent) return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code, channel: error.channel });
  if (error instanceof ReservationLinkUrlNotSet) return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
  if (error instanceof ReservationLinkChanged) return res.status(error.statusCode).json({ success: false, error: error.message });
  if (error instanceof UnitNotInPropertyManagementError) return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
  if (error instanceof ReservationRuleError) return res.status(400).json({ success: false, error: error.message });
  if (error instanceof AccessRefused) return res.status(error.statusCode).json(accessRefusalBody(error));
  if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, error: error.message });
  logger.error(`Error ${what}:`, error);
  return res.status(500).json({ success: false, error: `Failed to ${what}` });
}

/** GET /units/:unitId/reservations/links */
export const listPmReservationLinksForUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const unit = await assertUnitInCompany(req.params.unitId, companyId);
    if (!unit) return res.status(404).json({ success: false, error: "Unit not found" });
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;
    const data = await listReservationLinks({ companyId, unitId: unit.id, scope: pmRecordScope(req.user, companyId) });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "list the unit's reservation links");
  }
};

/**
 * POST /units/:unitId/reservations/links
 * { personId, holdFrom (YYYY-MM-DD, the move-in date), holdUntil (YYYY-MM-DD), depositMinor, channel ("SMS" | "WHATSAPP"), sentTo? }
 * The terms are quoted to the named person and the link is sent. Nothing is reserved and no money moves.
 */
export const issuePmReservationLinkForUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const unit = await assertUnitInCompany(req.params.unitId, companyId);
    if (!unit) return res.status(404).json({ success: false, error: "Unit not found" });
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;
    const b = req.body ?? {};
    const data = await issueReservationLink({
      companyId,
      byUserId: req.user?.id ?? null,
      scope: pmRecordScope(req.user, companyId),
      unitId: unit.id,
      personId: b.personId,
      holdFrom: b.holdFrom,
      holdUntil: b.holdUntil,
      depositMinor: b.depositMinor,
      channel: b.channel,
      sentTo: b.sentTo,
    });
    await createAuditLog({
      action: "CREATE",
      entityType: "RESERVATION_LINK",
      entityId: data.id,
      newData: data,
      companyId,
      userId: req.user?.id,
      description: `Reservation link sent by ${data.channel}`,
      metadata: { module: "admin-reservations", unitId: unit.id, personId: data.personId },
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "send the reservation link");
  }
};

/** POST /reservations/links/:linkId/revoke  { reason } : the link is withdrawn; the row and its reason stay. */
export const revokePmReservationLink = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await revokeReservationLink({
      companyId,
      byUserId: req.user?.id ?? null,
      scope: pmRecordScope(req.user, companyId),
      linkId: req.params.linkId,
      reason: req.body?.reason,
    });
    await createAuditLog({
      action: "UPDATE",
      entityType: "RESERVATION_LINK",
      entityId: data.id,
      newData: data,
      companyId,
      userId: req.user?.id,
      description: "Reservation link withdrawn",
      metadata: { module: "admin-reservations", unitId: data.unitId, reason: data.revokedReason },
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "withdraw the reservation link");
  }
};
