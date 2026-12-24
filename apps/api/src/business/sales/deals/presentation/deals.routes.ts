/** The paths NestJS serves for this module, written ONCE (ADR-060): the admin mount's /sales/deals. src/routes/nest/binders/sales.ts guards them. */
const BASE = "api/v1/admin/sales/deals";

export const SALES_DEALS_ROUTE = BASE;
export const SALES_DEAL_ROUTE = `${BASE}/:dealId`;
