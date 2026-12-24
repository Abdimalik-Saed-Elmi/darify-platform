/**
 * The paths NestJS serves for this module, written ONCE (ADR-060), on the admin mount alone: AssociationStatement.Routes.ts's
 * and Association.Routes.ts's. src/routes/nest/binders/associations.ts guards them. The rest of a Building's period
 * (its reads, amendment, shared parts and committee) is ../../building-door's.
 */
const BASE = "api/v1/admin/associations";
const ONE = `${BASE}/:associationId`;

export const ASSOCIATION_OWNER_STATEMENT_ROUTE = `${ONE}/owners/:personId/statement`;
export const ASSOCIATION_STATEMENT_ROUTE = `${ONE}/statement`;
export const ASSOCIATION_RECONCILIATIONS_ROUTE = `${ONE}/reconciliations`;
export const ASSOCIATION_UNRESOLVED_RECONCILIATIONS_ROUTE = `${ONE}/reconciliations/unresolved`;
export const ASSOCIATION_RECONCILIATION_RESOLVE_ROUTE = `${ONE}/reconciliations/:reconciliationId/resolve`;

export const ASSOCIATIONS_ROUTE = BASE;
export const ASSOCIATION_QUOTA_PREVIEW_ROUTE = `${BASE}/quota-preview`;
export const ASSOCIATION_BUILDING_ATTACH_ROUTE = `${BASE}/buildings/:buildingId/attachment`;
export const ASSOCIATION_BUILDING_END_ROUTE = `${BASE}/buildings/:buildingId/attachment/end`;
export const ASSOCIATION_BUILDING_PERIODS_ROUTE = `${ONE}/building-attachments`;
export const ASSOCIATION_ROUTE = ONE;
export const ASSOCIATION_MEMBERSHIP_ROUTE = `${ONE}/membership`;
export const ASSOCIATION_PERIOD_OWNERS_ROUTE = `${ONE}/period-owners`;
