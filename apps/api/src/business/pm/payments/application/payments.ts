/**
 * TENANT PAYMENTS ON NESTJS: the port the controller is given.
 *
 * The handlers are PaymentController.ts's, MOVED UNCHANGED to ../infrastructure/payment-handlers.ts: each reads the
 * request and writes the response itself, exactly as it did behind the Express router, so every check runs in the same
 * order with the same answers. The controller is given them by token and never imports infrastructure (ADR-057's layer
 * rule); the guard chains in front of each route are the composition root's (src/routes/nest/binders/payments.ts).
 *
 * The request and response are the Express objects Nest hands the controller (`@Req()`, `@Res()`); this layer names no
 * package, so their types are opaque here.
 */
export const PAYMENT_HANDLERS = Symbol("PAYMENT_HANDLERS");

export type PaymentHandler = (req: never, res: never) => Promise<unknown>;

export interface PaymentHandlers {
  listPayments: PaymentHandler;
  createBulkPayments: PaymentHandler;
  createPayment: PaymentHandler;
  getPaymentById: PaymentHandler;
  cancelPayment: PaymentHandler;
  getPaymentReceiptContextHandler: PaymentHandler;
  sendPaymentReceiptHandler: PaymentHandler;
  refundWaafiPayment: PaymentHandler;
  getTenantPaymentContext: PaymentHandler;
}
