/**
 * The paths NestJS serves for this module, written ONCE (ADR-060), on the admin mount alone: Levy.Routes.ts's, under
 * /assoc/associations, and LevyPayment.Routes.ts's, under /associations. src/routes/nest/binders/associations.ts guards them.
 */
const LEVIED = "api/v1/admin/assoc/associations/:associationId";
const PAID = "api/v1/admin/associations/:associationId";

export const ASSOC_BUDGETS_ROUTE = `${LEVIED}/budgets`;
export const ASSOC_BUDGET_CANCEL_ROUTE = `${LEVIED}/budgets/:budgetId/cancel`;
export const ASSOC_LEVY_RUNS_ROUTE = `${LEVIED}/levy-runs`;
export const ASSOC_LEVIES_ROUTE = `${LEVIED}/levies`;
export const ASSOC_LEVY_EXCLUSIONS_ROUTE = `${LEVIED}/levy-exclusions`;
export const ASSOC_LEVY_NOTICE_ROUTE = `${LEVIED}/levies/:levyId/notice`;

export const ASSOC_LEVY_PAYMENTS_ROUTE = `${PAID}/levy-payments`;
export const ASSOC_LEVY_PAYMENT_CORRECT_ROUTE = `${PAID}/levy-payments/:levyPaymentId/correct`;
export const ASSOC_LEVY_PAYMENT_RECEIPT_ROUTE = `${PAID}/levy-payments/:levyPaymentId/receipt`;
export const ASSOC_ARREARS_ROUTE = `${PAID}/arrears`;
export const ASSOC_ARREARS_REMINDERS_ROUTE = `${PAID}/arrears/send-reminders`;
