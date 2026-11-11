import { Request as ExpressRequest, Response } from "express";
import logger from "@/utils/logger";
import { AppError } from "@/utils/errors";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { denyIfManagerBuildingDenied } from "@/utils/manager-scope";
import { assertUnitInCompany } from "@/utils/unit-access";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import { createReservation, getReservation, listReservations, refundReservation, ReservationStateChanged } from "@/areas/pm/reservation/reservation.service";
import { IllegalReservationTransition, ReservationRuleError } from "@/areas/pm/reservation/reservation-rules";
import { pmRecordScope } from "@/areas/pm/record-scope";
import { AccessRefused, accessRefusalBody } from "@/areas/platform/access/access-refusal";

/**
 * PM Reservations (brief 14 D; round 10 R10-D1 to D5, D8): /admin/units/:unitId/reservations and
 * /admin/reservations. By pattern of the sales Deal controller (DealController.ts) and the Lease
 * controller it sits beside: the Company from the token, `{ success, data }` answers, an audit row
 * per change, the manager's Building scope at the route AND pm's record scope in the service. Every
 * change is a named transition; the body carries its date (`occurredAt`, default now) and a `note`,
 * and the signed-in user is recorded as who made it.
 *
 * Not here, by decision: conversion into a Lease (R10-D6), forfeit (R10-D7), daily letting (R10-D9 (b)).
 */
interface Request extends ExpressRequest {
  user?: { id: string; email: string; role: string; companyId?: string; name?: string; buildingIds?: string[] };
}

function respondError(res: Response, error: unknown, what: string) {
  if (error instanceof IllegalReservationTransition || error instanceof ReservationStateChanged) {
    return res.status(409).json({ success: false, error: error.message });
  }
  if (error instanceof ReservationRuleError) return res.status(400).json({ success: false, error: error.message });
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
 * { personId, holdUntil (YYYY-MM-DD), depositMinor, moneyAccountId, paymentMethodId?, occurredAt?, note? }
 * The prospective tenant's holding deposit is received and the Unit is held until the date.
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
      holdUntil: b.holdUntil,
      depositMinor: b.depositMinor,
      moneyAccountId: b.moneyAccountId,
      paymentMethodId: b.paymentMethodId,
    });
    await createAuditLog({
      action: "CREATE",
      entityType: "RESERVATION",
      entityId: data.id,
      newData: data,
      companyId,
      userId: req.user?.id,
      metadata: { module: "admin-reservations", unitId: unit.id },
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
