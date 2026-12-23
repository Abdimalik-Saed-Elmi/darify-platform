/**
 * PM'S RESERVATIONS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express routers called, UNCHANGED and where they were
 * (src/controller/admin/lease/ReservationController.ts and ReservationLinkController.ts, and
 * src/controller/public/ReservationLinkPageController.ts). Each reads the request and writes the response itself, so every check runs in the same order, with the same
 * transactions, audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's
 * layer rule); the guard chain is the composition root's (src/routes/nest/binders/property.ts and reservations.ts).
 */
export const RESERVATION_HANDLERS = Symbol("RESERVATION_HANDLERS");

export type ReservationHandler = (req: never, res: never) => Promise<unknown>;

export interface ReservationHandlers {
  listPmReservationsForUnit: ReservationHandler;
  createPmReservationForUnit: ReservationHandler;
  listPmReservationLinksForUnit: ReservationHandler;
  issuePmReservationLinkForUnit: ReservationHandler;
  listPmReservations: ReservationHandler;
  getPmReservation: ReservationHandler;
  refundPmReservation: ReservationHandler;
  convertPmReservation: ReservationHandler;
  forfeitPmReservation: ReservationHandler;
  revokePmReservationLink: ReservationHandler;
  viewReservationLink: ReservationHandler;
}
