import { Module, type DynamicModule } from "@nestjs/common";
import { listOwnerPayments } from "@/controller/admin/owner/OwnerFinanceController";
import { OWNER_PAYMENT_HANDLERS, type OwnerPaymentHandlers } from "./application/owner-payments";
import { OwnerPaymentsController } from "./presentation/owner-payments.controller";

/** The handler, bound to the port by token. */
export const ownerPaymentHandlers: OwnerPaymentHandlers = { listOwnerPayments } as unknown as OwnerPaymentHandlers;

/** THE OWNERS WITH THEIR BALANCES: GET /financial/owner-payments on both mounts. The guard chains are the composition root's. */
@Module({})
export class OwnerPaymentsModule {
  static register(): DynamicModule {
    return {
      module: OwnerPaymentsModule,
      controllers: [OwnerPaymentsController],
      providers: [{ provide: OWNER_PAYMENT_HANDLERS, useValue: ownerPaymentHandlers }],
    };
  }
}
