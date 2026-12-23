import type { Handler } from "./handler";

/**
 * Plan 02 M01: Cash & Bank, its accounts and each account's movements (stage 04). #205: NestJS's
 * (src/business/books/cash-and-bank); the Express handlers are deleted. Answered by the NestJS CashAndBankController,
 * composed as its module composes it - see ../cash-and-bank-screens.ts.
 */
export async function cashAndBankHandlers() {
  const m = await import("../cash-and-bank-screens");
  return {
    listAccounts: m.listAccounts as Handler,
    getAccountById: m.getAccountById as Handler,
  };
}

/**
 * #205 (P3 M01): the account writes the appended step C1 calls (../extensions/06-c1-bank-deposit.ts). Loaded by the
 * step, after stage 05, so the core scenario's load order is untouched.
 */
export async function cashAndBankAccountWriteHandlers() {
  const m = await import("../cash-and-bank-screens");
  return {
    createAccount: m.createAccount as Handler,
    setAccountOpeningBalance: m.setAccountOpeningBalance as Handler,
  };
}

/** #205 (P3 M01): the Transfers (bank deposits) the appended step C1 records, lists and deletes. */
export async function transferHandlers() {
  const m = await import("../cash-and-bank-screens");
  return {
    listBankDeposits: m.listBankDeposits as Handler,
    createBankDeposit: m.createBankDeposit as Handler,
    deleteBankDeposit: m.deleteBankDeposit as Handler,
  };
}
