/**
 * The paths NestJS serves for pm's Reservations, written ONCE (ADR-060): staff's on the admin mount only. The controller registers them
 * and the composition root (src/routes/nest/binders/property.ts) puts the admin mount's guards, then
 * requirePmForWrites("/units/:unitId/reservations"), in front of exactly these paths (ReservationUnderUnit.Routes.ts).
 * /reservations is behind requirePmForWrites("/reservations") and the public link behind its own rate limiter
 * (src/routes/nest/binders/reservations.ts).
 */
export const UNIT_RESERVATIONS_ROUTE = "api/v1/admin/units/:unitId/reservations";
export const UNIT_RESERVATION_LINKS_ROUTE = "api/v1/admin/units/:unitId/reservations/links";
export const RESERVATIONS_ROUTE = "api/v1/admin/reservations";
export const RESERVATION_BY_ID_ROUTE = "api/v1/admin/reservations/:reservationId";
export const RESERVATION_REFUND_ROUTE = "api/v1/admin/reservations/:reservationId/refund";
export const RESERVATION_CONVERT_ROUTE = "api/v1/admin/reservations/:reservationId/convert";
export const RESERVATION_FORFEIT_ROUTE = "api/v1/admin/reservations/:reservationId/forfeit";
export const RESERVATION_LINK_REVOKE_ROUTE = "api/v1/admin/reservations/links/:linkId/revoke";
/** Public: the person holding the link has no login. */
export const RESERVATION_LINK_PAGE_ROUTE = "api/v1/auth/reservation-link/:token";
