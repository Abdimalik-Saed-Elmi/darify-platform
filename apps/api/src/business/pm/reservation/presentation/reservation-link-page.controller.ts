import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { RESERVATION_HANDLERS, type ReservationHandlers } from "../application/reservations";
import { RESERVATION_LINK_PAGE_ROUTE } from "./reservations.routes";

/**
 * THE NAMED RESERVATION LINK'S PUBLIC PAGE ON NESTJS (ADR-060). One GET and nobody signs in: the person holding the link is
 * a prospect with no login. It is a read; there is no public write. Its own rate limiter stands in front of it
 * (src/routes/nest/binders/reservations.ts), never sign-in's.
 */
@Controller()
export class ReservationLinkPageController {
  constructor(@Inject(RESERVATION_HANDLERS) private readonly handlers: ReservationHandlers) {}

  /** GET /auth/reservation-link/:token (viewReservationLink). */
  @Get(RESERVATION_LINK_PAGE_ROUTE)
  view(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.viewReservationLink(req as never, res as never);
  }
}
