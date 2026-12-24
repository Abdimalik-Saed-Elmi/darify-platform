/**
 * The paths NestJS serves for Owner Invoices, written ONCE. The controller registers them and the composition root
 * (src/routes/nest/binders/owner-invoices.ts) puts each mount's legacy guard chain in front of exactly these paths.
 *
 * Express mounted one router, Financial.Routes.ts, on both mounts, and ran requirePmForWrites("/financial/owner-invoices")
 * on /owner-invoices before any handler, and requirePmForWrites("/financial/owner-invoice-payments") on their payments.
 */
const on = <P extends string>(rest: P) =>
  ({ admin: `api/v1/admin/financial/owner-invoices${rest}`, manager: `api/v1/manager/financial/owner-invoices${rest}` }) as const;

export const OWNER_INVOICE_KPIS_ROUTES = on("/kpis");
export const OWNER_INVOICE_DRAFT_ROUTES = on("/draft");
export const OWNER_INVOICE_GENERATE_PREVIEW_ROUTES = on("/generate/preview");
export const OWNER_INVOICE_GENERATE_ROUTES = on("/generate");
export const OWNER_INVOICES_ROUTES = on("");
export const OWNER_INVOICE_BY_ID_ROUTES = on("/:ownerInvoiceId");
export const OWNER_INVOICE_CANCEL_ROUTES = on("/:ownerInvoiceId/cancel");
export const OWNER_INVOICE_PAYMENTS_ROUTES = on("/:ownerInvoiceId/payments");
export const OWNER_INVOICE_MESSAGE_CONTEXT_ROUTES = on("/:ownerInvoiceId/message-context");
export const OWNER_INVOICE_SEND_ROUTES = on("/:ownerInvoiceId/send");

/** The payments of Owner Invoices, a group of their own below /financial. */
const onPayments = <P extends string>(rest: P) =>
  ({ admin: `api/v1/admin/financial/owner-invoice-payments${rest}`, manager: `api/v1/manager/financial/owner-invoice-payments${rest}` }) as const;

export const OWNER_INVOICE_PAYMENT_LIST_ROUTES = onPayments("");
export const OWNER_INVOICE_PAYMENT_BY_ID_ROUTES = onPayments("/:paymentId");
export const OWNER_INVOICE_PAYMENT_CANCEL_ROUTES = onPayments("/:paymentId/cancel");
export const OWNER_INVOICE_PAYMENT_MESSAGE_CONTEXT_ROUTES = onPayments("/:paymentId/message-context");
export const OWNER_INVOICE_PAYMENT_SEND_ROUTES = onPayments("/:paymentId/send");
