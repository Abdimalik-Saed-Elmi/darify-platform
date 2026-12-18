/**
 * The paths NestJS serves for pm's invoices, written ONCE (issue #222, P3 M02). The controller registers them and the
 * composition root (src/routes/nest/binders/invoices.ts) puts each mount's legacy guard chain, and the Property
 * Management write gate Financial.Routes.ts mounted on /invoices, in front of exactly these paths.
 *
 * Still on Express, on purpose: POST /invoices, PUT /invoices/:invoiceId, /invoices/bulk-generate and
 * /invoices/auto-generate (on Express until after go-live, issue #222), and the WaafiPay routes (M04).
 */
const of = <T extends string>(path: T) => ({ admin: `api/v1/admin/financial/invoices${path}`, manager: `api/v1/manager/financial/invoices${path}` }) as const;

export const INVOICES_ROUTES = of("");
export const INVOICE_KPIS_ROUTES = of("/kpis");
export const INVOICE_BULK_PREVIEW_ROUTES = of("/bulk-generate/preview");
export const INVOICE_BY_ID_ROUTES = of("/:invoiceId");
export const INVOICE_REMINDER_CONTEXT_ROUTES = of("/:invoiceId/reminder-context");
export const INVOICE_SEND_REMINDER_ROUTES = of("/:invoiceId/send-reminder");
export const INVOICE_CANCEL_ROUTES = of("/:invoiceId/cancel");
