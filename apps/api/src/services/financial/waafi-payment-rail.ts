import { PAYMENT_RAIL_KIND, registerPaymentRailHandler, type PaymentRailHandler } from "@/services/books/ports/payment-rail-port";
import { finalizeWaafiApprovalOrAlarm, handleWaafiPayHppWebhook, WaafiPayInvoiceError } from "./waafi-invoice-payment.service";

/**
 * pm's handler on the books' payment rail (P2-1 slice 7, R9-25 (a); ADR-009):
 * a WaafiPay transaction that pays a rent Invoice. The books' webhook
 * controller used to import the two functions below; it now reaches them here,
 * by kind, and they are called with the same arguments.
 *
 * Nothing about recording a gateway Payment changed: the amount check on a
 * signed approval (AMOUNT_REFUSED), the rule that an ended transaction stays
 * ended unless the signed, amount-checked webhook says otherwise, the
 * WAAFI_APPROVED_NOT_RECORDED row when an approval cannot be recorded, are all
 * in `waafi-invoice-payment.service.ts`, untouched.
 */
export const rentInvoicePaymentRail: PaymentRailHandler = {
  area: "pm",
  kind: PAYMENT_RAIL_KIND.RENT_INVOICE,
  finalizeApproval: (tx, response, origin) => finalizeWaafiApprovalOrAlarm(tx, response, origin),
  handleSignedEvent: (input) => handleWaafiPayHppWebhook(input),
  // The controller's own test before the port: `error instanceof WaafiPayInvoiceError && error.code !== "NOT_FOUND"`.
  isExpectedRefusal: (error): error is Error => error instanceof WaafiPayInvoiceError && error.code !== "NOT_FOUND",
};

/** Plug pm's rent-Invoice handler into the books' payment rail. Idempotent. Called by `registerPmBooksPorts`. */
export function registerPmPaymentRail(): void {
  registerPaymentRailHandler(rentInvoicePaymentRail);
}
