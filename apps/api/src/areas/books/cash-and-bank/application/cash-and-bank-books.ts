/*
 * The inputs, as FinancialValidation.ts's schemas give them after parsing (ADR-057: the application layer imports
 * nothing outside its module, so they are written out here; the controller passes each schema's parsed data, and tsc
 * holds the two equal).
 */
type AccountKind = "CASH" | "MOBILE_MONEY" | "BANK" | "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE";
type AccountDetails = { name: string; code?: string; type: AccountKind; bankName?: string; accountNumber?: string; description?: string; isActive?: boolean };
/** accountOpeningBalanceSchema */
export type AccountOpening = { openingBalance: number; openingDate: Date };
/** accountCreateSchema */
export type AccountCreate = AccountDetails & AccountOpening;
/** accountUpdateSchema */
export type AccountUpdate = Partial<AccountDetails>;
/** paymentMethodCreateSchema */
export type PaymentMethodCreate = { name: string; description?: string; isActive?: boolean };
/** paymentMethodUpdateSchema */
export type PaymentMethodUpdate = Partial<PaymentMethodCreate>;
/** bankDepositCreateSchema */
export type TransferCreate = { amount: number; depositedAt: Date; fromAccountId: string; toAccountId: string; referenceNumber?: string; notes?: string };
/** brief 9 SW: whether a Module's Book is being read or written (src/areas/platform/entitlements/current-use.ts AccessMode). */
export type AccessMode = "read" | "write";

/** The port's injection token (cash-and-bank.module.ts binds it to ServiceCashAndBankBooks). */
export const CASH_AND_BANK_BOOKS = Symbol("CASH_AND_BANK_BOOKS");

/** A row as the database answered it; the controller answers it as it is, as Express did. */
export type Row = Record<string, unknown> & { id: string };

/**
 * THE CASH & BANK CORE, AS THE BOOKS KEEP IT (issue #205, P3 M01). WRAP, DO NOT REWRITE: each method is one step the
 * Express handlers (AccountController.ts, PaymentMethodController.ts, BankDepositController.ts at the pinned ref) took,
 * moved verbatim into the infrastructure that implements this port - the same Prisma calls, the same services
 * (withCashAndBankTransaction, postOpeningBalance, postCashAndBankOpening, postTransfer, undoTransfer), the same
 * filters. No arithmetic is here or there: every amount is the posting services'. The controller keeps each handler's
 * branching, so the order of the checks - and so every answer - is the Express handler's.
 *
 * What runs inside one transaction and what does not is unchanged: openAccount, setOpeningBalance, recordTransfer and
 * undoTransfer are each ONE withCashAndBankTransaction; editAccount, retireAccount and the three payment-method writes
 * are direct writes outside any transaction, as they were. None of the three controllers wrote an AuditLog row, and
 * none is written here.
 */
export interface CashAndBankBooks {
  // ---- Cash & Bank Accounts
  listAccounts(companyId: string, includeInactive: boolean): Promise<Row[]>;
  /** A live account of the Company with its latest fifty movements, newest first. */
  accountWithMovements(companyId: string, accountId: string): Promise<Row | null>;
  /** brief 9 SW: a Module's Book's account answers only while the Company may use that Module. */
  accountVisible(companyId: string, accountId: string, mode: AccessMode): Promise<boolean>;
  liveAccount(companyId: string, accountId: string): Promise<(Row & { name: string; balance: number }) | null>;
  /** brief 16 P3-B: `bookRef` is hidden from whole-row reads (ADR-018), so it is read by name. */
  accountBookRef(companyId: string, accountId: string): Promise<string | null>;
  codeTaken(companyId: string, code: string | undefined | null, excludeId?: string): Promise<boolean>;
  /** One transaction: the Account, its Opening Balance, its Ledger Account and (on or after the Books Start Date) the journal entry. */
  openAccount(companyId: string, input: AccountCreate, recordedById: string | undefined): Promise<Row>;
  editAccount(accountId: string, data: AccountUpdate): Promise<Row>;
  /** One transaction: the Opening Balance of an account created before Opening Balances existed, and its posting. */
  setOpeningBalance(companyId: string, accountId: string, input: AccountOpening, recordedById: string | undefined): Promise<Row>;
  retireAccount(accountId: string): Promise<void>;
  // ---- payment methods
  listPaymentMethods(companyId: string, includeInactive: boolean): Promise<Row[]>;
  livePaymentMethod(companyId: string, methodId: string): Promise<Row | null>;
  createPaymentMethod(companyId: string, data: PaymentMethodCreate): Promise<Row>;
  updatePaymentMethod(methodId: string, data: PaymentMethodUpdate): Promise<Row>;
  retirePaymentMethod(methodId: string): Promise<void>;
  // ---- Transfers (bank deposits)
  listTransfers(companyId: string): Promise<Row[]>;
  /** A live, active account of the Company's own Book (brief 9 AS, R6-E-1: never an association's money Account). */
  transferAccount(companyId: string, accountId: string): Promise<Row | null>;
  /** One transaction: the Transfer, both accounts moved and the journal entry posted. */
  recordTransfer(companyId: string, input: TransferCreate, recordedById: string | undefined): Promise<Row>;
  liveTransfer(companyId: string, depositId: string): Promise<Row | null>;
  /**
   * One transaction: the Transfer retired, both accounts reversed, the journal entry reversed. False (nothing written)
   * when the Transfer was no longer live inside the transaction - a concurrent DELETE won it (#211).
   */
  undoTransfer(companyId: string, transfer: Row, recordedById: string | undefined): Promise<boolean>;
}
