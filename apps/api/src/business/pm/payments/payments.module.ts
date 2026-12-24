import { Module, type DynamicModule } from "@nestjs/common";
import { PAYMENT_HANDLERS, type PaymentHandlers } from "./application/payments";
import {
  cancelPayment,
  createBulkPayments,
  createPayment,
  getPaymentById,
  getPaymentReceiptContextHandler,
  getTenantPaymentContext,
  listPayments,
  refundWaafiPayment,
  sendPaymentReceiptHandler,
} from "./infrastructure/payment-handlers";
import { PaymentsController } from "./presentation/payments.controller";

/** The handlers, bound to the port by token. */
export const paymentHandlers: PaymentHandlers = {
  listPayments,
  createBulkPayments,
  createPayment,
  getPaymentById,
  cancelPayment,
  getPaymentReceiptContextHandler,
  sendPaymentReceiptHandler,
  refundWaafiPayment,
  getTenantPaymentContext,
} as unknown as PaymentHandlers;

/**
 * TENANT PAYMENTS: every route of /financial/payments and the payment form's read of a tenant, on both mounts. The module registers the routes and nothing in
 * front of them: the guard chains (each mount's, then the Property Management write gate) are the composition root's.
 */
@Module({})
export class PaymentsModule {
  static register(): DynamicModule {
    return {
      module: PaymentsModule,
      controllers: [PaymentsController],
      providers: [{ provide: PAYMENT_HANDLERS, useValue: paymentHandlers }],
    };
  }
}
