/** The paths NestJS serves for this module, written ONCE (ADR-060): the admin mount's /sales/deals. src/routes/nest/binders/sales.ts guards them. */
const BASE = "api/v1/admin/sales/deals";

export const SALES_DEALS_ROUTE = BASE;
export const SALES_DEAL_ROUTE = `${BASE}/:dealId`;
export const SALES_DEAL_RESERVE_ROUTE = `${BASE}/:dealId/reserve`;
export const SALES_DEAL_WITHDRAW_ROUTE = `${BASE}/:dealId/withdraw`;
export const SALES_DEAL_FALL_THROUGH_ROUTE = `${BASE}/:dealId/fall-through`;
export const SALES_DEAL_FORFEIT_ROUTE = `${BASE}/:dealId/forfeit`;
export const SALES_DEAL_START_CLOSING_ROUTE = `${BASE}/:dealId/start-closing`;
export const SALES_DEAL_CLOSE_ROUTE = `${BASE}/:dealId/close`;
export const SALES_DEAL_DEPOSIT_CORRECTION_ROUTE = `${BASE}/:dealId/deposit-correction`;
export const SALES_DEAL_DOCUMENTS_ROUTE = `${BASE}/:dealId/documents`;
