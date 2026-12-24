/**
 * The paths NestJS serves for tenant Payments, written ONCE. The controller registers them and the composition root
 * (src/routes/nest/binders/payments.ts) puts each mount's legacy guard chain in front of exactly these paths.
 *
 * Express mounted one router, Financial.Routes.ts, on both mounts, and ran requirePmForWrites("/financial/payments") on
 * /payments before any handler. /tenants/:tenantId/payment-context was that router's too, outside the gate.
 */
const on = <P extends string>(rest: P) =>
  ({ admin: `api/v1/admin/financial/payments${rest}`, manager: `api/v1/manager/financial/payments${rest}` }) as const;

export const PAYMENTS_ROUTES = on("");
export const PAYMENTS_BULK_ROUTES = on("/bulk");
export const PAYMENT_BY_ID_ROUTES = on("/:paymentId");
export const PAYMENT_CANCEL_ROUTES = on("/:paymentId/cancel");
export const PAYMENT_RECEIPT_CONTEXT_ROUTES = on("/:paymentId/receipt-context");
export const PAYMENT_SEND_RECEIPT_ROUTES = on("/:paymentId/send-receipt");
export const PAYMENT_REFUND_WAAFI_ROUTES = on("/:paymentId/refund-waafi");
export const TENANT_PAYMENT_CONTEXT_ROUTES = {
  admin: "api/v1/admin/financial/tenants/:tenantId/payment-context",
  manager: "api/v1/manager/financial/tenants/:tenantId/payment-context",
} as const;
