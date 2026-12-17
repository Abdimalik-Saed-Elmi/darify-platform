import type { Handler } from "./handler";

/** Plan 02 M01: Cash & Bank, its accounts and each account's movements (stage 04). */
export async function cashAndBankHandlers() {
  const ctl = await import("../../../src/controller/admin/financial/AccountController");
  return {
    listAccounts: ctl.listAccounts as Handler,
    getAccountById: ctl.getAccountById as Handler,
  };
}

/**
 * #205 (P3 M01): the account writes the appended step C1 calls (../extensions/06-c1-bank-deposit.ts). Loaded by the
 * step, after stage 05, so the core scenario's load order is untouched.
 */
export async function cashAndBankAccountWriteHandlers() {
  const ctl = await import("../../../src/controller/admin/financial/AccountController");
  return {
    createAccount: ctl.createAccount as Handler,
    setAccountOpeningBalance: ctl.setAccountOpeningBalance as Handler,
  };
}

/** #205 (P3 M01): the Transfers (bank deposits) the appended step C1 records, lists and deletes. */
export async function transferHandlers() {
  const ctl = await import("../../../src/controller/admin/financial/BankDepositController");
  return {
    listBankDeposits: ctl.listBankDeposits as Handler,
    createBankDeposit: ctl.createBankDeposit as Handler,
    deleteBankDeposit: ctl.deleteBankDeposit as Handler,
  };
}
