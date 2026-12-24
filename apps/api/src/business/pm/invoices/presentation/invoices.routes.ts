/**
 * The paths NestJS serves for pm's invoices, written ONCE (issue #222, P3 M02). The controller registers them and the
 * composition root (src/routes/nest/binders/invoices.ts) puts each mount's legacy guard chain, and the Property
 * Management write gate Financial.Routes.ts mounted on /invoices, in front of exactly these paths.
 *
 * ADR-060 brought the rest: raise, edit, the two runs and the WaafiPay routes (invoice-writes.controller.ts).
 */
const of = <T extends string>(path: T) => ({ admin: `api/v1/admin/financial/invoices${path}`, manager: `api/v1/manager/financial/invoices${path}` }) as const;

export const INVOICES_ROUTES = of("");
export const INVOICE_KPIS_ROUTES = of("/kpis");
export const INVOICE_BULK_PREVIEW_ROUTES = of("/bulk-generate/preview");
export const INVOICE_BY_ID_ROUTES = of("/:invoiceId");
export const INVOICE_REMINDER_CONTEXT_ROUTES = of("/:invoiceId/reminder-context");
export const INVOICE_SEND_REMINDER_ROUTES = of("/:invoiceId/send-reminder");
export const INVOICE_CANCEL_ROUTES = of("/:invoiceId/cancel");
export const INVOICE_BULK_GENERATE_ROUTES = of("/bulk-generate");
export const INVOICE_AUTO_GENERATE_ROUTES = of("/auto-generate");
export const INVOICE_PAY_WAAFI_ROUTES = of("/:invoiceId/pay-waafi");
export const INVOICE_WAAFI_STATUS_ROUTES = of("/:invoiceId/waafi-status/:referenceId");
export const INVOICE_WAAFI_CANCEL_ROUTES = of("/:invoiceId/waafi-cancel/:referenceId");
export const INVOICE_WAAFI_SETTLE_ROUTES = of("/:invoiceId/waafi-settle/:referenceId");

/** Whether the Company can be paid by WaafiPay. Beside /invoices, not below it, so the write gate of /invoices is not in front of it. */
export const WAAFIPAY_AVAILABILITY_ROUTES = { admin: "api/v1/admin/financial/waafipay/availability", manager: "api/v1/manager/financial/waafipay/availability" } as const;
