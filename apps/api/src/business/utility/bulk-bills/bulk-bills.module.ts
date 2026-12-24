import { Module, type DynamicModule } from "@nestjs/common";
import { cancelBill, cancelPayment, createBill, getBill, getContext, listBills, payBill } from "@/controller/admin/utility/BulkUtilityBillController";
import { BULK_BILLS_HANDLERS, type BulkBillsHandlers } from "./application/bulk-bills";
import { BulkBillsController } from "./presentation/bulk-bills.controller";

/** The handlers, bound to the port by token. */
export const bulkBillsHandlers: BulkBillsHandlers = {
  getContext,
  listBills,
  createBill,
  cancelPayment,
  getBill,
  payBill,
  cancelBill,
} as unknown as BulkBillsHandlers;

/** THE BULK BILLS OF IN-HOUSE SERVICE PROVIDERS (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class BulkBillsModule {
  static register(): DynamicModule {
    return {
      module: BulkBillsModule,
      controllers: [BulkBillsController],
      providers: [{ provide: BULK_BILLS_HANDLERS, useValue: bulkBillsHandlers }],
    };
  }
}
