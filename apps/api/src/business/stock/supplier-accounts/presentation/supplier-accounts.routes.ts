/**
 * The paths NestJS serves for Supplier accounts, written ONCE (ADR-060): admin mount only.
 * src/routes/nest/binders/supplier-accounts.ts puts the admin mount's guards in front of exactly these paths.
 */
const at = <P extends string>(rest: P) => `api/v1/admin/supplier-accounts${rest}` as const;

export const SUPPLIER_ACCOUNTS_ROUTE = at("");
export const SUPPLIER_BILL_PAYMENTS_ROUTE = at("/bills/:billId/payments");
export const SUPPLIER_BILL_CANCEL_ROUTE = at("/bills/:billId/cancel");
export const SUPPLIER_PAYMENT_CANCEL_ROUTE = at("/payments/:paymentId/cancel");
export const SUPPLIER_ACCOUNT_BY_ID_ROUTE = at("/:supplierId");
export const SUPPLIER_ACCOUNT_BILLS_ROUTE = at("/:supplierId/bills");
export const SUPPLIER_ACCOUNT_PAYOUTS_ROUTE = at("/:supplierId/payouts");
