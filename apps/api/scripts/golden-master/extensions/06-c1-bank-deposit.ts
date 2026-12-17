/**
 * APPENDED STEP C1 (issue #205, P3 M01; plan 02 section 3, M01's "add" column): A BANK DEPOSIT, AN ACCOUNT'S OPENING
 * BALANCE, A DEPOSIT DELETED - against the books the core scenario (stages 00-05) left, on the demo company, at the
 * frozen "today" of 2025-03-18 and within the trial balance's month.
 *
 *   1. a Cash & Bank Account is opened WITH an Opening Balance (POST /financial/accounts): the account, its first
 *      movement, its Ledger Account and the Opening Balance journal entry;
 *   2. an account from before Opening Balances existed - no endpoint makes one any more, so it is written as such rows
 *      were (a balance of 0, no openingBalance, no openingDate) - gets its Opening Balance (POST
 *      /financial/accounts/:accountId/opening-balance), and a second one is refused (400);
 *   3. two Transfers are recorded (POST /financial/bank-deposits): Cash box into the new account, and EVC Plus into
 *      Salaam Bank; a Transfer from an account to itself is refused (400);
 *   4. the first Transfer is deleted (DELETE /financial/bank-deposits/:depositId): both accounts and the journal entry
 *      reversed, the Transfer retired; deleting it again answers 404;
 *   5. the Transfers list, and the books after (trial balance at 2025-03-31, every journal line, Cash & Bank).
 *
 * Every call goes through ../handlers/cash-and-bank.ts (Express at the pin; the NestJS CashAndBankController once
 * the slice re-points it), as the demo admin.
 */
import type { Handler } from "../handlers/handler";
import { cashAndBankAccountWriteHandlers, transferHandlers } from "../handlers/cash-and-bank";
import type { Call } from "../scenario";
import type { ExtensionContext, ExtensionOutput } from "./index";

const STEP = "C1 bank deposit, account opening balance, deposit delete";

export async function run(ctx: ExtensionContext): Promise<ExtensionOutput[]> {
  const accounts = await cashAndBankAccountWriteHandlers();
  const transfers = await transferHandlers();
  const { call, ok, db, company } = ctx;
  const transcript: Array<{ step: string; request: unknown; response: Call }> = [];
  const record = (step: string, request: unknown, response: Call) => {
    transcript.push({ step, request, response });
    return response;
  };
  const idOf = async (code: string) => {
    const row = await db.account.findFirst({ where: { companyId: company.id, code, isDeleted: false }, select: { id: true } });
    if (!row) throw new Error(`${STEP}: no live Cash & Bank Account with code ${code}`);
    return row.id;
  };

  // 1. an account opened with its Opening Balance
  const openBody = { name: "C1 Dahabshiil Bank", code: "C1-DAH", type: "BANK", bankName: "Dahabshiil", accountNumber: "C1-0001", openingBalance: 2500.5, openingDate: "2025-03-03" };
  ok(record("open an account with an Opening Balance", openBody, await call(accounts.createAccount as Handler, { body: openBody })), "C1 open account");

  // 2. an account from before Opening Balances, then its Opening Balance, then a second one refused
  const legacy = await db.account.create({ data: { companyId: company.id, name: "C1 Petty Cash", code: "C1-PETTY", type: "CASH", balance: 0 } });
  const openingBody = { openingBalance: 300, openingDate: "2025-03-02" };
  ok(record("set the Opening Balance of an account from before Opening Balances", openingBody,
    await call(accounts.setAccountOpeningBalance as Handler, { params: { accountId: legacy.id }, body: openingBody })), "C1 opening balance");
  const again = record("set it again: refused", { openingBalance: 5, openingDate: "2025-03-02" },
    await call(accounts.setAccountOpeningBalance as Handler, { params: { accountId: legacy.id }, body: { openingBalance: 5, openingDate: "2025-03-02" } }));
  if (again.status !== 400) throw new Error(`${STEP}: a second Opening Balance answered ${again.status}, not 400`);

  // 3. two Transfers, and one from an account to itself refused
  const cash = await idOf("CASH");
  const dah = await idOf("C1-DAH");
  const evc = await idOf("EVC");
  const salaam = await idOf("SALAAM");
  const first = { amount: 750, depositedAt: "2025-03-10", fromAccountId: cash, toAccountId: dah, referenceNumber: "C1-DEP-0001", notes: "Cash banked" };
  ok(record("record a Transfer: Cash box into C1 Dahabshiil Bank", { ...first, fromAccountId: "CASH", toAccountId: "C1-DAH" },
    await call(transfers.createBankDeposit as Handler, { body: first })), "C1 first transfer");
  const second = { amount: 400.25, depositedAt: "2025-03-12", fromAccountId: evc, toAccountId: salaam, referenceNumber: "C1-DEP-0002" };
  ok(record("record a Transfer: EVC Plus into Salaam Bank", { ...second, fromAccountId: "EVC", toAccountId: "SALAAM" },
    await call(transfers.createBankDeposit as Handler, { body: second })), "C1 second transfer");
  const self = record("a Transfer from an account to itself: refused", { amount: 10, depositedAt: "2025-03-12", fromAccountId: "CASH", toAccountId: "CASH" },
    await call(transfers.createBankDeposit as Handler, { body: { amount: 10, depositedAt: "2025-03-12", fromAccountId: cash, toAccountId: cash } }));
  if (self.status !== 400) throw new Error(`${STEP}: a Transfer to the same account answered ${self.status}, not 400`);

  // 4. the first Transfer deleted, then deleted again
  const dep = await db.bankDeposit.findFirst({ where: { companyId: company.id, referenceNumber: "C1-DEP-0001" }, select: { id: true } });
  if (!dep) throw new Error(`${STEP}: the first Transfer was not written`);
  ok(record("delete the first Transfer", { depositId: "C1-DEP-0001" },
    await call(transfers.deleteBankDeposit as Handler, { params: { depositId: dep.id } })), "C1 delete transfer");
  const gone = record("delete it again: not found", { depositId: "C1-DEP-0001" },
    await call(transfers.deleteBankDeposit as Handler, { params: { depositId: dep.id } }));
  if (gone.status !== 404) throw new Error(`${STEP}: deleting a deleted Transfer answered ${gone.status}, not 404`);

  // 5. the list, and the books after
  const list = ok(await call(transfers.listBankDeposits as Handler, {}), "C1 transfers list");
  return [
    { file: "transcript.json", endpoint: "POST /financial/accounts; POST /financial/accounts/:accountId/opening-balance; POST /financial/bank-deposits; DELETE /financial/bank-deposits/:depositId", screen: "Cash & Bank: new account, Opening Balance, Transfer, delete Transfer", value: transcript },
    { file: "bank-deposits.json", endpoint: "GET /financial/bank-deposits", screen: "Cash & Bank: Transfers", value: list },
    { file: "books-after.json", endpoint: "GET /accounting/trial-balance?asOf=2025-03-31; journal lines; GET /financial/accounts(/:accountId)", screen: "Accounting: trial balance; Cash & Bank", value: await ctx.booksAfter() },
  ];
}
