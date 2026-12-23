import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { RESERVATION_HANDLERS, type ReservationHandlers } from "../application/reservations";
import { UNIT_RESERVATION_LINKS_ROUTE, UNIT_RESERVATIONS_ROUTE } from "./reservations.routes";

/**
 * PM'S RESERVATIONS ON NESTJS (ADR-060): a Unit's reservations and its named reservation links. Each route answers through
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
}
