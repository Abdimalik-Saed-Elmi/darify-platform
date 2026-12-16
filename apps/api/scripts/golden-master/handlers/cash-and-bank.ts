import type { Handler } from "./handler";

/** Plan 02 M01: Cash & Bank, its accounts and each account's movements (stage 04). */
export async function cashAndBankHandlers() {
  const ctl = await import("../../../src/controller/admin/financial/AccountController");
  return {
    listAccounts: ctl.listAccounts as Handler,
    getAccountById: ctl.getAccountById as Handler,
  };
}
