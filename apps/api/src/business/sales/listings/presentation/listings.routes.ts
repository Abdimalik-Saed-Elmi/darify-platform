/** The paths NestJS serves for this module, written ONCE (ADR-060): the admin mount's /sales. src/routes/nest/binders/sales.ts guards them. */
const BASE = "api/v1/admin/sales";

export const SALES_BUILDING_ATTACHMENT_ROUTE = `${BASE}/buildings/:buildingId/attachment`;
export const SALES_LISTINGS_ROUTE = `${BASE}/listings`;
export const SALES_LISTING_ROUTE = `${BASE}/listings/:listingId`;
export const SALES_LISTING_STATE_ROUTE = `${BASE}/listings/:listingId/state`;
