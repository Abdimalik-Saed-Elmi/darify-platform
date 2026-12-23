/**
 * The paths NestJS serves for the Company's Persons, written ONCE (issue #106). The controller registers them and
 * the composition root (src/routes/nest/ported-routes.ts) puts the admin mount's legacy guard chain in front of
 * exactly these paths, so a path cannot be served without its guards by being spelt twice.
 *
 * Only the admin mount has /persons (src/routes/admin/index.ts). POST /persons/:personId/owner-login is
 * platform's (src/platform/owner-login), on NestJS too since ADR-060.
 */
export const PERSON_LIST_ROUTE = "api/v1/admin/persons";

/** POST /persons: the same path as the list, another method. */
export const PERSON_CREATE_ROUTE = PERSON_LIST_ROUTE;

export const PERSON_BY_ID_ROUTE = "api/v1/admin/persons/:personId";
