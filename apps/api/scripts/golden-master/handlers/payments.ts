import type { Handler } from "./handler";

/** Plan 02 M03: the payment handlers the golden master calls (P01-P24, cancellations, refunds, receipts). */
export async function paymentHandlers() {
  const ctl = await import("../../../src/business/pm/payments/infrastructure/payment-handlers");
  return {
    createPayment: ctl.createPayment as Handler,
    createBulkPayments: ctl.createBulkPayments as Handler,
    cancelPayment: ctl.cancelPayment as Handler,
    refundWaafiPayment: ctl.refundWaafiPayment as Handler,
    getPaymentById: ctl.getPaymentById as Handler,
    getPaymentReceiptContextHandler: ctl.getPaymentReceiptContextHandler as Handler,
  };
}
