import { Module, type DynamicModule } from "@nestjs/common";
import {
  convertPmReservation,
  createPmReservationForUnit,
  forfeitPmReservation,
  getPmReservation,
  listPmReservations,
  listPmReservationsForUnit,
  refundPmReservation,
} from "@/controller/admin/lease/ReservationController";
import { issuePmReservationLinkForUnit, listPmReservationLinksForUnit, revokePmReservationLink } from "@/controller/admin/lease/ReservationLinkController";
import { viewReservationLink } from "@/controller/public/ReservationLinkPageController";
import { RESERVATION_HANDLERS, type ReservationHandlers } from "./application/reservations";
import { ReservationLinkPageController } from "./presentation/reservation-link-page.controller";
import { ReservationsController } from "./presentation/reservations.controller";

/** The handlers, bound to the port by token. */
export const reservationHandlers: ReservationHandlers = {
  listPmReservationsForUnit,
  createPmReservationForUnit,
  listPmReservationLinksForUnit,
  issuePmReservationLinkForUnit,
  listPmReservations,
  getPmReservation,
  refundPmReservation,
  convertPmReservation,
  forfeitPmReservation,
  revokePmReservationLink,
  viewReservationLink,
} as unknown as ReservationHandlers;

/**
 * PM'S RESERVATIONS MODULE (ADR-060). It registers the routes and nothing in front of them: the guard chains (the admin
 * mount's, then the pm write gate; the public link's rate limiter) are the composition root's, exactly as the Express router files owned it.
 */
@Module({})
export class ReservationsModule {
  static register(): DynamicModule {
    return {
      module: ReservationsModule,
      controllers: [ReservationsController, ReservationLinkPageController],
      providers: [{ provide: RESERVATION_HANDLERS, useValue: reservationHandlers }],
    };
  }
}
