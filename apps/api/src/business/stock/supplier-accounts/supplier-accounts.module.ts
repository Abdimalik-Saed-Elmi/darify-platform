import { Module, type DynamicModule } from "@nestjs/common";
import {
  getSupplierAccount,
  getSupplierAccounts,
  postCancelSupplierBill,
  postCancelSupplierPayment,
  postSupplierBill,
  postSupplierPayment,
  postSupplierPayout,
} from "@/controller/admin/supplier/SupplierAccountController";
import { SUPPLIER_ACCOUNT_HANDLERS, type SupplierAccountHandlers } from "./application/supplier-accounts";
import { SupplierAccountsController } from "./presentation/supplier-accounts.controller";

/** The handlers, bound to the port by token. */
export const supplierAccountHandlers: SupplierAccountHandlers = {
  getSupplierAccounts,
  postSupplierPayment,
  postCancelSupplierBill,
  postCancelSupplierPayment,
  getSupplierAccount,
  postSupplierBill,
  postSupplierPayout,
} as unknown as SupplierAccountHandlers;

/**
 * STOCK'S SUPPLIER ACCOUNTS MODULE (ADR-060). It registers the routes and nothing in front of them: the guard chain (the
 * admin mount's) is the composition root's, exactly as the Express mount owned it.
 */
@Module({})
export class SupplierAccountsModule {
  static register(): DynamicModule {
    return {
      module: SupplierAccountsModule,
      controllers: [SupplierAccountsController],
      providers: [{ provide: SUPPLIER_ACCOUNT_HANDLERS, useValue: supplierAccountHandlers }],
    };
  }
}
