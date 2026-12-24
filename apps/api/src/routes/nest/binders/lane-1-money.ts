import type { AreaBinder } from "./index";
import { accountingBinder } from "./accounting";
import { managerFinancialsBinder } from "./manager-financials";
import { ownerInvoicesBinder } from "./owner-invoices";
import { ownerPaymentsBinder } from "./owner-payments";
import { paymentsBinder } from "./payments";
import { utilityChargesBinder } from "./utility-charges";
import { waafiPayWebhooksBinder } from "./waafipay-webhooks";

/**
 * LANE 1 OF THE STACK CHANGE (ADR-060). The lane's worker appends each module's binder here, in merge order, and never
 * edits ./index.ts. Never insert, never reorder.
 */
export const LANE_1_BINDERS: readonly AreaBinder[] = [
  paymentsBinder, // tenant Payments: every /financial/payments route
  ownerInvoicesBinder, // Owner Invoices: every /financial/owner-invoices and /financial/owner-invoice-payments route
  utilityChargesBinder, // Utility Charges: every /financial/utility-charges route
  ownerPaymentsBinder, // the Owners with their balances: GET /financial/owner-payments
  managerFinancialsBinder, // GET /manager/financials
  accountingBinder, // the books: every route of /accounting, admin mount only
  waafiPayWebhooksBinder, // the two public WaafiPay webhooks
];
