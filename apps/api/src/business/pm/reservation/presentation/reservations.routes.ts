/**
 * The paths NestJS serves for pm's Reservations, written ONCE (ADR-060), admin mount only. The controller registers them
 * and the composition root (src/routes/nest/binders/property.ts) puts the admin mount's guards, then
 * requirePmForWrites("/units/:unitId/reservations"), in front of exactly these paths (ReservationUnderUnit.Routes.ts).
 * /reservations itself is still Reservation.Routes.ts's, on Express.
 */
export const UNIT_RESERVATIONS_ROUTE = "api/v1/admin/units/:unitId/reservations";
export const UNIT_RESERVATION_LINKS_ROUTE = "api/v1/admin/units/:unitId/reservations/links";
