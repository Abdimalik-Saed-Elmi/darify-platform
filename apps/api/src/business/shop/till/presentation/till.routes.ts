/**
 * The paths NestJS serves for the till, its sales and the Shop Accounts, written ONCE (ADR-060). The controller registers them
 * and src/routes/nest/binders/till.ts puts each mount's guards in front of exactly these paths. The Shop Products
 * (/pos/products) are src/business/shop/products's.
 */
const on = <P extends string>(rest: P) => ({ admin: `api/v1/admin/pos${rest}`, manager: `api/v1/manager/pos${rest}` }) as const;

export const POS_CATALOG_ROUTES = on("/catalog");
export const POS_TENANT_UNITS_ROUTES = on("/tenant-units/:tenantId");
export const POS_SALES_ROUTES = on("/sales");
export const POS_SALE_BY_ID_ROUTES = on("/sales/:saleId");
export const POS_SALE_VOID_ROUTES = on("/sales/:saleId/void");
export const POS_LEDGERS_ROUTES = on("/ledger");
export const POS_LEDGER_BY_TENANT_ROUTES = on("/ledger/:tenantId");
export const POS_LEDGER_PAYMENTS_ROUTES = on("/ledger/:tenantId/payments");
