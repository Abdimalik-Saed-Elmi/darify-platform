/**
 * SUPPLIER ACCOUNTS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions SupplierAccount.Routes.ts called, UNCHANGED and where they were
 * (src/controller/admin/supplier/SupplierAccountController.ts). Each reads the request and writes the response itself, so
 * every check runs in the same order, with the same transactions, postings and answers. The controller is given them by
 * token and never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/supplier-accounts.ts), as the admin mount owned it.
 */
export const SUPPLIER_ACCOUNT_HANDLERS = Symbol("SUPPLIER_ACCOUNT_HANDLERS");

export type SupplierAccountHandler = (req: never, res: never) => Promise<unknown>;

export interface SupplierAccountHandlers {
  getSupplierAccounts: SupplierAccountHandler;
  postSupplierPayment: SupplierAccountHandler;
  postCancelSupplierBill: SupplierAccountHandler;
  postCancelSupplierPayment: SupplierAccountHandler;
  getSupplierAccount: SupplierAccountHandler;
  postSupplierBill: SupplierAccountHandler;
  postSupplierPayout: SupplierAccountHandler;
}
