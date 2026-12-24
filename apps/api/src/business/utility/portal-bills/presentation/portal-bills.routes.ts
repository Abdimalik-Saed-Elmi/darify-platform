/** The paths NestJS serves for this module, written ONCE (ADR-060): src/routes/utility/index.ts's, on its one mount. src/routes/nest/binders/utility.ts guards them. */
const BASE = "api/v1/utility";

export const PORTAL_BUILDINGS_ROUTE = `${BASE}/property/buildings`;
export const PORTAL_OCCUPIED_UNITS_ROUTE = `${BASE}/occupied-units`;
export const PORTAL_UNIT_PENDING_BILLS_ROUTE = `${BASE}/units/:unitId/pending-bills`;
export const PORTAL_UNIT_STATEMENT_CONTEXT_ROUTE = `${BASE}/units/:unitId/statement-reminder-context`;
export const PORTAL_UNIT_STATEMENT_SEND_ROUTE = `${BASE}/units/:unitId/send-pending-statement`;
export const PORTAL_UNIT_BILLING_CONTEXT_ROUTE = `${BASE}/units/:unitId/billing-context`;
export const PORTAL_BILLS_ROUTE = `${BASE}/bills`;
export const PORTAL_BILLS_BULK_ROUTE = `${BASE}/bills/bulk`;
export const PORTAL_BILL_ROUTE = `${BASE}/bills/:billId`;
export const PORTAL_BILL_SEND_ROUTE = `${BASE}/bills/:billId/send`;
export const PORTAL_BILL_MARK_PAID_ROUTE = `${BASE}/bills/:billId/mark-paid`;
export const PORTAL_BILL_SEND_CONTEXT_ROUTE = `${BASE}/bills/:billId/send-context`;
export const PORTAL_BILL_REMINDER_CONTEXT_ROUTE = `${BASE}/bills/:billId/reminder-context`;
export const PORTAL_BILL_REMINDER_SEND_ROUTE = `${BASE}/bills/:billId/send-reminder`;
