import { Module, type DynamicModule } from "@nestjs/common";
import { createPmReservationForUnit, listPmReservationsForUnit } from "@/controller/admin/lease/ReservationController";
import { issuePmReservationLinkForUnit, listPmReservationLinksForUnit } from "@/controller/admin/lease/ReservationLinkController";
import { RESERVATION_HANDLERS, type ReservationHandlers } from "./application/reservations";
import { ReservationsController } from "./presentation/reservations.controller";

/** The handlers, bound to the port by token. */
export const reservationHandlers: ReservationHandlers = {
  listPmReservationsForUnit,
  createPmReservationForUnit,
  listPmReservationLinksForUnit,
  issuePmReservationLinkForUnit,
} as unknown as ReservationHandlers;

/**
 * PM'S RESERVATIONS MODULE (ADR-060). It registers the routes and nothing in front of them: the guard chain (the admin
 * mount's, then the pm write gate) is the composition root's, exactly as the Express router files owned it.
 */
@Module({})
export class ReservationsModule {
  static register(): DynamicModule {
    return {
      module: ReservationsModule,
      controllers: [ReservationsController],
      providers: [{ provide: RESERVATION_HANDLERS, useValue: reservationHandlers }],
    };
  }
}
