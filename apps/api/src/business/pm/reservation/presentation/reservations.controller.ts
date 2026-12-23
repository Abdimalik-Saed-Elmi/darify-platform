import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { RESERVATION_HANDLERS, type ReservationHandlers } from "../application/reservations";
import {
  RESERVATION_BY_ID_ROUTE,
  RESERVATION_CONVERT_ROUTE,
  RESERVATION_FORFEIT_ROUTE,
  RESERVATION_LINK_REVOKE_ROUTE,
  RESERVATION_REFUND_ROUTE,
  RESERVATIONS_ROUTE,
  UNIT_RESERVATION_LINKS_ROUTE,
  UNIT_RESERVATIONS_ROUTE,
} from "./reservations.routes";

/**
 * PM'S RESERVATIONS ON NESTJS (ADR-060): a Unit's reservations and its named reservation links, and the Company's reservations. Each route answers through
 * the handler its Express router called (../application/reservations.ts). The bodies are checked by the service, by hand,
 * so no route names a schema.
 */
@Controller()
export class ReservationsController {
  constructor(@Inject(RESERVATION_HANDLERS) private readonly handlers: ReservationHandlers) {}

  /** GET /units/:unitId/reservations (listPmReservationsForUnit). */
  @Get(UNIT_RESERVATIONS_ROUTE)
  listOfUnit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPmReservationsForUnit(req as never, res as never);
  }

  /** POST /units/:unitId/reservations (createPmReservationForUnit): the holding deposit is received and the Unit is held. */
  @Post(UNIT_RESERVATIONS_ROUTE)
  createForUnit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createPmReservationForUnit(req as never, res as never);
  }

  /** GET /units/:unitId/reservations/links (listPmReservationLinksForUnit). */
  @Get(UNIT_RESERVATION_LINKS_ROUTE)
  listLinks(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPmReservationLinksForUnit(req as never, res as never);
  }

  /** POST /units/:unitId/reservations/links (issuePmReservationLinkForUnit): the terms are quoted and the link is sent. */
  @Post(UNIT_RESERVATION_LINKS_ROUTE)
  issueLink(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.issuePmReservationLinkForUnit(req as never, res as never);
  }

  /** POST /reservations/links/:linkId/revoke (revokePmReservationLink). */
  @Post(RESERVATION_LINK_REVOKE_ROUTE)
  revokeLink(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.revokePmReservationLink(req as never, res as never);
  }

  /** GET /reservations (listPmReservations). */
  @Get(RESERVATIONS_ROUTE)
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPmReservations(req as never, res as never);
  }

  /** GET /reservations/:reservationId (getPmReservation). */
  @Get(RESERVATION_BY_ID_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPmReservation(req as never, res as never);
  }

  /** POST /reservations/:reservationId/refund (refundPmReservation): the deposit is paid back and the Unit is free. */
  @Post(RESERVATION_REFUND_ROUTE)
  refund(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.refundPmReservation(req as never, res as never);
  }

  /** POST /reservations/:reservationId/convert (convertPmReservation): the Reservation becomes a Lease. */
  @Post(RESERVATION_CONVERT_ROUTE)
  convert(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.convertPmReservation(req as never, res as never);
  }

  /** POST /reservations/:reservationId/forfeit (forfeitPmReservation): the Company keeps the deposit. */
  @Post(RESERVATION_FORFEIT_ROUTE)
  forfeit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.forfeitPmReservation(req as never, res as never);
  }
}
