/**
 * WHAT THE PLATFORM BILLS A COMPANY, ON NESTJS (ADR-060): the ports the two controllers are given.
 *
 * The handlers are the functions the Express routers called, UNCHANGED and where they were (src/controller/global/billing/).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controllers are given them by token and never import infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/company-billing.ts).
 */
export const COMPANY_BILLING_HANDLERS = Symbol("COMPANY_BILLING_HANDLERS");
export const PLATFORM_PAYMENTS_HANDLERS = Symbol("PLATFORM_PAYMENTS_HANDLERS");

export type CompanyBillingHandler = (req: never, res: never) => Promise<unknown>;

/** MembershipController.ts, and PlatformWaafiPayController.ts for the two WaafiPay ones. */
export interface CompanyBillingHandlers {
  getCompaniesBilling: CompanyBillingHandler;
  getBillingSettings: CompanyBillingHandler;
  putBillingSettings: CompanyBillingHandler;
  assignPlanToCompany: CompanyBillingHandler;
  extendCompanyMembership: CompanyBillingHandler;
  getCompanyMemberships: CompanyBillingHandler;
  recordOneTimePayment: CompanyBillingHandler;
  createSubscriptionPaymentIntent: CompanyBillingHandler;
  markSubscriptionPaymentPaid: CompanyBillingHandler;
  paySubscriptionWaafi: CompanyBillingHandler;
  settlePlatformWaafiNotTaken: CompanyBillingHandler;
}

/** PaymentsController.ts. */
export interface PlatformPaymentsHandlers {
  listPayments: CompanyBillingHandler;
  exportPaymentsCsv: CompanyBillingHandler;
  getPaymentById: CompanyBillingHandler;
}
