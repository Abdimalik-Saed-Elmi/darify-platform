/** The paths NestJS serves for this module, written ONCE (ADR-060): src/routes/admin/utility/BulkUtilityBill.Routes.ts's, on its one mount. src/routes/nest/binders/utility.ts guards them. */
const BASE = "api/v1/admin/bulk-utility-bills";

export const BULK_BILLS_CONTEXT_ROUTE = `${BASE}/context`;
export const BULK_BILLS_ROUTE = BASE;
export const BULK_BILL_PAYMENT_CANCEL_ROUTE = `${BASE}/payments/:paymentId/cancel`;
export const BULK_BILL_ROUTE = `${BASE}/:billId`;
export const BULK_BILL_PAYMENTS_ROUTE = `${BASE}/:billId/payments`;
export const BULK_BILL_CANCEL_ROUTE = `${BASE}/:billId/cancel`;
