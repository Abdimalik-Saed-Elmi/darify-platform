/** Lane 1 (ADR-060): every route this lane has moved to NestJS, written by hand as "METHOD /api/v1/<mount>/<path>". ./index.ts says who reads it. */
export const LANE_1_MOVED: readonly string[] = [
  // Tenant Payments: every /payments route of Financial.Routes.ts on both mounts.
  "GET /api/v1/admin/financial/payments",
  "POST /api/v1/admin/financial/payments/bulk",
  "POST /api/v1/admin/financial/payments",
  "GET /api/v1/admin/financial/payments/:paymentId",
  "POST /api/v1/admin/financial/payments/:paymentId/cancel",
  "DELETE /api/v1/admin/financial/payments/:paymentId",
  "GET /api/v1/admin/financial/payments/:paymentId/receipt-context",
  "POST /api/v1/admin/financial/payments/:paymentId/send-receipt",
  "POST /api/v1/admin/financial/payments/:paymentId/refund-waafi",
  "GET /api/v1/manager/financial/payments",
  "POST /api/v1/manager/financial/payments/bulk",
  "POST /api/v1/manager/financial/payments",
  "GET /api/v1/manager/financial/payments/:paymentId",
  "POST /api/v1/manager/financial/payments/:paymentId/cancel",
  "DELETE /api/v1/manager/financial/payments/:paymentId",
  "GET /api/v1/manager/financial/payments/:paymentId/receipt-context",
  "POST /api/v1/manager/financial/payments/:paymentId/send-receipt",
  "POST /api/v1/manager/financial/payments/:paymentId/refund-waafi",
];
