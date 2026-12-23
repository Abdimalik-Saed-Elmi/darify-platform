import { Request as ExpressRequest, Response } from "express";
import logger from "@/utils/logger";
import { AppError } from "@/utils/errors";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { denyIfManagerBuildingDenied } from "@/utils/manager-scope";
import { assertUnitInCompany } from "@/utils/unit-access";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import {
  convertReservation,
  createReservation,
  forfeitReservation,
  getReservation,
  listReservations,
  refundReservation,
  ReservationStateChanged,
} from "@/business/pm/reservation/reservation.service";
import { JournalRuleError } from "@/services/books/journal-rules";
import { IllegalReservationTransition, ReservationRuleError } from "@/business/pm/reservation/reservation-rules";
import { pmRecordScope } from "@/business/pm/record-scope";
import { UnitNotInPropertyManagementError } from "@/business/pm/pm-unit-scope";
import { AccessRefused, accessRefusalBody } from "@/platform/access/access-refusal";

/**
 * PM Reservations (brief 14 D; round 10 R10-D1 to D5, D8): /admin/units/:unitId/reservations and
 * /admin/reservations. By pattern of the sales Deal controller (DealController.ts) and the Lease
 * controller it sits beside: the Company from the token, `{ success, data }` answers, an audit row
 * per change, the manager's Building scope at the route AND pm's record scope in the service. Every
 * change is a named transition; the body carries its date (`occurredAt`, default now) and a `note`,
 * and the signed-in user is recorded as who made it.
 *
 * Brief 15 C adds the move-in date (`holdFrom`, R10-R1), "Convert to lease" (R10-R4, R5) and forfeit
 * (R10-R6). Not here, by decision: daily letting (R10-D9 (b)).
 */
interface Request extends ExpressRequest {
  user?: { id: string; email: string; role: string; companyId?: string; name?: string; buildingIds?: string[] };
}

function respondError(res: Response, error: unknown, what: string) {
  if (error instanceof IllegalReservationTransition || error instanceof ReservationStateChanged) {
    return res.status(409).json({ success: false, error: error.message });
  }
  // Brief 17: the Unit is not in Property Management; refused by name, with its code (409).
  if (error instanceof UnitNotInPropertyManagementError) return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
  if (error instanceof ReservationRuleError) return res.status(400).json({ success: false, error: error.message });
  // brief 15 C: the rent books' own refusals on the conversion's Payment (overpaid charge, books not open).
  if (error instanceof JournalRuleError) return res.status(400).json({ success: false, error: error.message });
  const money = cashAndBankRuleMessage(error);
  if (money) return res.status(400).json({ success: false, error: money });
  if (error instanceof AccessRefused) return res.status(error.statusCode).json(accessRefusalBody(error));
  if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, error: error.message });
  logger.error(`Error ${what}:`, error);
  return res.status(500).json({ success: false, error: `Failed to ${what}` });
}

const attribution = (req: Request, companyId: string) => ({
  companyId,
  byUserId: req.user?.id ?? null,
  occurredAt: (req.body?.occurredAt as string | undefined) ?? null,
  note: typeof req.body?.note === "string" ? req.body.note : null,
  scope: pmRecordScope(req.user, companyId),
});

/** GET /reservations?unitId=&personId=&state=&live= */
export const listPmReservations = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await listReservations({ companyId, unitId: req.query.unitId, personId: req.query.personId, state: req.query.state, live: req.query.live, scope: pmRecordScope(req.user, companyId) });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "list reservations");
  }
};

/** GET /units/:unitId/reservations?live= : the Unit's reservations (its live hold, if any, first in the list). */
export const listPmReservationsForUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const unit = await assertUnitInCompany(req.params.unitId, companyId);
    if (!unit) return res.status(404).json({ success: false, error: "Unit not found" });
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;
    const data = await listReservations({ companyId, unitId: unit.id, live: req.query.live, scope: pmRecordScope(req.user, companyId) });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "list the unit's reservations");
  }
};

/** GET /reservations/:reservationId (with its events) */
export const getPmReservation = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await getReservation({ companyId, reservationId: req.params.reservationId, scope: pmRecordScope(req.user, companyId) });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "load the reservation");
  }
};

/**
 * POST /units/:unitId/reservations
 * { personId, holdFrom (YYYY-MM-DD, the move-in date), holdUntil (YYYY-MM-DD), depositMinor, moneyAccountId, paymentMethodId?, occurredAt?, note? }
 * The prospective tenant's holding deposit is received and the Unit is held from the move-in date until the hold-until date.
 */
export const createPmReservationForUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const unit = await assertUnitInCompany(req.params.unitId, companyId);
    if (!unit) return res.status(404).json({ success: false, error: "Unit not found" });
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;
    const b = req.body ?? {};
    const data = await createReservation({
      ...attribution(req, companyId),
      unitId: unit.id,
      personId: b.personId,
      holdFrom: b.holdFrom,
      holdUntil: b.holdUntil,
      depositMinor: b.depositMinor,
      moneyAccountId: b.moneyAccountId,
      paymentMethodId: b.paymentMethodId,
      // The owner, 18 November 2026, 15:25 section 1: the named link this deposit consumes, if any.
      reservationLinkId: b.reservationLinkId,
    });
    await createAuditLog({
      action: "CREATE",
      entityType: "RESERVATION",
      entityId: data.id,
      newData: data,
      companyId,
      userId: req.user?.id,
      metadata: { module: "admin-reservations", unitId: unit.id, ...(b.reservationLinkId != null ? { reservationLinkId: String(b.reservationLinkId) } : {}) },
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "record the reservation");
  }
};

/** POST /reservations/:reservationId/refund  { refundAccountId?, occurredAt?, note? } : the holding deposit is paid back. */
export const refundPmReservation = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await refundReservation({ ...attribution(req, companyId), reservationId: req.params.reservationId, refundAccountId: req.body?.refundAccountId });
    await createAuditLog({
      action: "UPDATE",
      entityType: "RESERVATION",
      entityId: data.id,
      newData: data,
      companyId,
      userId: req.user?.id,
      description: "Holding deposit refunded",
      metadata: { module: "admin-reservations", unitId: data.unitId },
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "refund the holding deposit");
  }
};

/**
 * POST /reservations/:reservationId/convert  { leaseId, refundAccountId?, occurredAt?, note? }
 * Brief 15 C (R10-R4 (a), R10-R5 (a)): "Convert to lease". The holding deposit transfers onto the named
 * Lease (the reserving Person's, on the same Unit) as one non-cash Payment on its deposit Invoice; any
 * excess is refunded from `refundAccountId` (default: the Account it was paid into).
 */
export const convertPmReservation = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await convertReservation({
      ...attribution(req, companyId),
      reservationId: req.params.reservationId,
      leaseId: req.body?.leaseId,
      refundAccountId: req.body?.refundAccountId,
    });
    await createAuditLog({
      action: "UPDATE",
      entityType: "RESERVATION",
      entityId: data.id,
      newData: data,
      companyId,
      userId: req.user?.id,
      description: "Reservation converted to a lease; holding deposit transferred",
      metadata: { module: "admin-reservations", unitId: data.unitId, leaseId: data.convertedLeaseId },
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "convert the reservation to a lease");
  }
};

/**
 * POST /reservations/:reservationId/forfeit  { occurredAt?, note? }
 * Brief 15 C (R10-R6 (a)): the holding deposit is forfeited to Forfeited Holding Deposits, owed to owners.
 */
export const forfeitPmReservation = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await forfeitReservation({ ...attribution(req, companyId), reservationId: req.params.reservationId });
    await createAuditLog({
      action: "UPDATE",
      entityType: "RESERVATION",
      entityId: data.id,
      newData: data,
      companyId,
      userId: req.user?.id,
      description: "Holding deposit forfeited, owed to the unit's owners",
      metadata: { module: "admin-reservations", unitId: data.unitId },
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondError(res, error, "forfeit the holding deposit");
  }
};
