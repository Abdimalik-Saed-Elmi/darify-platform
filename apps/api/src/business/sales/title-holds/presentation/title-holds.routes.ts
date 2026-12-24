/** The paths NestJS serves for this module, written ONCE (ADR-060): the admin mount's /sales/title. src/routes/nest/binders/sales.ts guards them. */
const BASE = "api/v1/admin/sales/title";

export const SALES_DOUBLE_SALE_ROUTE = `${BASE}/deals/:dealId/double-sale`;
export const SALES_HOLDS_ROUTE = `${BASE}/holds`;
export const SALES_HOLD_ROUTE = `${BASE}/holds/:holdId`;
export const SALES_HOLD_PRINT_ROUTE = `${BASE}/holds/:holdId/print`;
export const SALES_HOLD_RESOLVE_ROUTE = `${BASE}/holds/:holdId/resolve`;
