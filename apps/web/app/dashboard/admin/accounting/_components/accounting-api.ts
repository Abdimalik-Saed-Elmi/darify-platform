"use client";

import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";

/** Types and fetchers for the books (server: /api/v1/admin/accounting). Admin only. */

export type LedgerAccountKind = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";

export const KIND_LABEL: Record<LedgerAccountKind, string> = {
  ASSET: "Asset",
  LIABILITY: "Liability",
  EQUITY: "Equity",
  REVENUE: "Revenue",
  EXPENSE: "Expense",
};

/** What a Company-added account of each kind is used for. */
export const KIND_CONNECTION: Record<LedgerAccountKind, string> = {
  EXPENSE: "Offered as an Expense Category",
  REVENUE: "Offered as an income type",
  ASSET: "Used only in Manual Journals",
  LIABILITY: "Used only in Manual Journals",
  EQUITY: "Used only in Manual Journals",
};

export type ChartAccount = {
  id: string;
  name: string;
  code: string | null;
  kind: LedgerAccountKind;
  systemKey: string | null;
  isBuiltIn: boolean;
  isActive: boolean;
  connectedTo: string;
  cashAndBankAccountId: string | null;
  expenseCategories: string[];
  debit: number;
  credit: number;
  balance: number;
  canRename: boolean;
  canDeactivate: boolean;
};

export type ChartGroup = {
  kind: LedgerAccountKind;
  label: string;
  total: number;
  accounts: ChartAccount[];
};

export type ChartOfAccounts = { booksStartDate: string | null; groups: ChartGroup[] };

export type SourceRef = { type: string; id: string; parentId?: string; itemKind?: string } | null;

export type HistoryLine = {
  id: string;
  date: string;
  journalEntryId: string;
  memo: string;
  debit: number;
  credit: number;
  runningBalance: number;
  sourceType: string | null;
  source: SourceRef;
  isManual: boolean;
  number: number | null;
  isReversal: boolean;
  isReversed: boolean;
  /** Who and where, in words (not ids). */
  tenant?: string | null;
  unit?: string | null;
  party?: string | null;
};

export type AccountHistory = {
  /** Its opening balance (set on the account, or on its Cash & Bank Account) and whether it can be set here. */
  accountOpening?: {
    amount: number;
    date: string | null;
    editable: boolean;
    why: string | null;
    cashAndBankAccountId: string | null;
  };
  /** For Owner and Supplier accounts: the balance per Owner / Supplier. */
  parties?: {
    by: "OWNER" | "SUPPLIER" | "TENANT";
    rows: { id: string | null; name: string; detail: string | null; href: string | null; lines: number; balance: number }[];
  } | null;
  account: {
    id: string;
    name: string;
    code: string | null;
    kind: LedgerAccountKind;
    isBuiltIn: boolean;
    systemKey: string | null;
    cashAndBankAccountId: string | null;
    connectedTo: string;
  };
  openingBalance: number;
  closingBalance: number;
  truncated: boolean;
  lines: HistoryLine[];
};

export type PostableAccount = {
  id: string;
  name: string;
  code: string | null;
  kind: LedgerAccountKind;
  cashAndBankAccountId: string | null;
  balance: number;
};

export type ManualJournal = {
  id: string;
  number: number | null;
  date: string;
  memo: string;
  totalAmount: number;
  reversedAt: string | null;
  reversedById: string | null;
  reason: string | null;
  createdAt: string;
  lines: {
    id: string;
    debit: number;
    credit: number;
    memo: string | null;
    ledgerAccountId: string;
    accountName: string;
    accountCode: string | null;
  }[];
};

/** Records since the System Start Date still waiting for (or just given) their Journal Entry. */
export type CatchUp = {
  booksStartDate: string | null;
  counts: Partial<Record<string, number>>;
  total: number;
  failed: { kind: string; id: string; error: string }[];
  warnings: string[];
  /** After a run: records still to post (the run stops after ~20s; ask again). */
  remaining?: number;
};

/**
 * What each catch-up kind is called on the System Start screen. `KindChips` falls back to the raw
 * kind, so a kind missing from here is shown to the person as SECURITY_DEPOSIT_REFUND rather than
 * as words: when a kind is added to CATCH_UP_KINDS in the API, it is added here in the same change.
 */
export const CATCH_UP_LABEL: Record<string, string> = {
  INVOICE: "Invoices",
  PAYMENT: "Payments",
  EXPENSE: "Expenses",
  TRANSFER: "Transfers",
  CASH_AND_BANK_OPENING: "Cash & Bank Opening Balances",
  OWNER_TOP_UP: "Owner Top-ups",
  OWNER_PAYOUT: "Owner Payouts",
  OWNER_INVOICE: "Owner Invoices",
  OWNER_INVOICE_PAYMENT: "Owner Invoice Payments",
  BULK_UTILITY_BILL: "Supplier service bills",
  BULK_UTILITY_BILL_PAYMENT: "Supplier service bill payments",
  SUPPLIER_BILL: "Supplier Bills",
  SUPPLIER_PAYMENT: "Supplier payments",
  PAYROLL_LINE: "Salary payments",
  SALARY_ADVANCE: "Salary advances",
  SALARY_ADVANCE_CANCEL: "Salary advances cancelled",
  SECURITY_DEPOSIT_REFUND: "Security Deposit refunds",
  PAYMENT_REFUND_KEPT: "Kept from partly refunded Payments",
  DEPOSIT_SETTLEMENT: "Security Deposit deductions at move-out",
  ADVANCE_RECOVERY: "Salary advances recovered in payroll",
  STOCK: "Stock movements",
  SHOP: "Shop sales and payments",
};

export type BooksSettings = {
  booksStartDate: string | null;
  locked: boolean;
  entryCount: number;
  catchUp: CatchUp;
  /** The system is bringing waiting records into the books in the background. */
  syncing?: boolean;
  /** The first day anything was recorded (suggested start date). */
  firstActivity?: { date: string; what: string } | null;
  /** Set by save / catch-up: what was just posted. */
  posted?: CatchUp;
};

export type SystemStartPreview = {
  booksStartDate: string;
  after: CatchUp;
  before: { invoices: number; payments: number };
};

export type SystemStartChangePreview = {
  from: string | null;
  to: string;
  direction: "LATER" | "EARLIER" | "SAME";
  toReverse: number;
  blockingManualJournals: { id: string; number: number | null; memo: string; date: string }[];
  openingBalancesConfirmed: boolean;
  after: CatchUp;
  before: { invoices: number; payments: number };
};

export type TenantBalances = {
  owed: { RENT: number; SECURITY_DEPOSIT: number; WATER: number; ELECTRICITY: number; WASTE: number; total: number };
  openInvoices: number;
  deposits: { invoiced: number; received: number; notYetReceived: number };
};

export const ACCOUNTING_KEYS = {
  all: ["accounting"] as const,
  chart: ["accounting", "chart"] as const,
  postable: ["accounting", "ledger-accounts"] as const,
  history: (id: string, from?: string, to?: string) =>
    ["accounting", "history", id, from ?? "", to ?? ""] as const,
  manualJournals: ["accounting", "manual-journals"] as const,
  settings: ["accounting", "settings"] as const,
  systemStartPreview: (date: string) => ["accounting", "system-start-preview", date] as const,
  systemStartChangePreview: (date: string) => ["accounting", "system-start-change-preview", date] as const,
  tenantBalances: ["accounting", "tenant-balances"] as const,
};

const BASE = "/api/v1/admin/accounting";

export async function accountingGet<T>(path: string): Promise<T> {
  const res = await apiFetch<T>(`${BASE}${path}`);
  if (!res.success) throw new Error(formatApiError(res.error));
  return res.data as T;
}

export async function accountingSend<T>(
  path: string,
  method: "POST" | "PUT" | "PATCH",
  body: unknown,
): Promise<T> {
  const res = await apiFetch<T>(`${BASE}${path}`, { method, body: JSON.stringify(body) });
  if (!res.success) throw new Error(formatApiError(res.error));
  return res.data as T;
}

/** "MJ-0007" */
export const manualJournalNo = (n: number | null | undefined) =>
  `MJ-${String(n ?? 0).padStart(4, "0")}`;

export const fmtDay = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

/** "YYYY-MM-DD" of a date in the viewer's calendar (for date inputs). */
export const toDateInput = (iso: string | Date) => {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const SOURCE_LABEL: Record<string, string> = {
  EXPENSE: "Expense",
  PAYROLL_LINE: "Payroll",
  ADVANCE_RECOVERY: "Payroll (advance recovered)",
  SALARY_ADVANCE: "Salary advance",
  SALARY_ADVANCE_CANCEL: "Salary advance cancelled",
  TRANSFER: "Transfer",
  CASH_AND_BANK_OPENING: "Opening Balance",
  MANUAL: "Manual Journal",
  INVOICE: "Invoice",
  PAYMENT: "Payment",
  PAYMENT_REFUND_KEPT: "Payment (part kept after refund)",
  OWNER_PAYOUT: "Owner Payout",
  OWNER_TOP_UP: "Owner Top-up",
  DEPOSIT_SETTLEMENT: "Security Deposit deductions",
  SECURITY_DEPOSIT_REFUND: "Security Deposit refund",
  OWNER_INVOICE: "Owner Invoice",
  OWNER_INVOICE_PAYMENT: "Owner Invoice payment",
  BULK_UTILITY_BILL: "Bulk Bill",
  BULK_UTILITY_BILL_PAYMENT: "Bulk Bill payment",
  STOCK_IN: "Stock In",
  STOCK_OPENING: "Opening Stock",
  SUPPLY_USAGE: "Supply usage",
  SHOP_SALE: "Shop sale",
  SHOP_ACCOUNT_PAYMENT: "Shop Account payment",
  STOCK_ADJUSTMENT: "Stock Adjustment",
  OPENING_BALANCES: "Opening Balances",
  OPENING_CATCH_UP: "Opening Balances (added later)",
  ACCOUNT_OPENING: "Opening balance",
  SUPPLIER_BILL: "Supplier Bill",
  SUPPLIER_PAYMENT: "Supplier payment",
};

/** A Supply's or Shop Product's page. */
const stockItemHref = (s: SourceRef) => {
  if (!s?.parentId) return null;
  return s.itemKind === "SHOP_PRODUCT"
    ? `/dashboard/admin/pos/products/${s.parentId}`
    : `/dashboard/admin/inventory/${s.parentId}`;
};

export const sourceLabel = (type: string | null | undefined) =>
  (type && SOURCE_LABEL[type]) || (type ? type.replace(/_/g, " ").toLowerCase() : "Entry");

/** Where the record that made a Journal Entry lives. */
export function sourceHref(line: { source: SourceRef; sourceType: string | null; journalEntryId: string }): string | null {
  const s = line.source;
  switch (line.sourceType) {
    case "EXPENSE":
      return s ? `/dashboard/admin/financial/expenses/${s.id}/edit` : null;
    case "TRANSFER":
      return "/dashboard/admin/financial/bank-deposits";
    case "PAYROLL_LINE":
    case "ADVANCE_RECOVERY":
      return s?.parentId ? `/dashboard/admin/hrm/payrolls/${s.parentId}` : "/dashboard/admin/hrm/payrolls";
    case "SALARY_ADVANCE":
    case "SALARY_ADVANCE_CANCEL":
      return "/dashboard/admin/hrm/advances";
    case "CASH_AND_BANK_OPENING":
      return "/dashboard/admin/financial/accounts";
    case "MANUAL":
      return `/dashboard/admin/accounting/manual-journals#${line.journalEntryId}`;
    case "INVOICE":
      return s ? `/dashboard/admin/financial/invoices/${s.id}` : null;
    case "PAYMENT":
    case "PAYMENT_REFUND_KEPT":
      return s ? `/dashboard/admin/financial/payments/${s.id}` : null;
    case "OWNER_PAYOUT":
    case "OWNER_TOP_UP":
      return s?.parentId ? `/dashboard/admin/owners/${s.parentId}` : "/dashboard/admin/owners";
    case "DEPOSIT_SETTLEMENT":
    case "SECURITY_DEPOSIT_REFUND":
      return s ? `/dashboard/admin/leases/${s.id}` : null;
    case "OWNER_INVOICE":
      return s ? `/dashboard/admin/financial/owner-invoices/${s.id}` : null;
    case "OWNER_INVOICE_PAYMENT":
      return s?.parentId ? `/dashboard/admin/financial/owner-invoices/${s.parentId}` : "/dashboard/admin/financial/owner-payments";
    case "BULK_UTILITY_BILL":
      return s ? `/dashboard/admin/utilities/bulk-bills?bill=${s.id}` : "/dashboard/admin/utilities/bulk-bills";
    case "BULK_UTILITY_BILL_PAYMENT":
      return s?.parentId ? `/dashboard/admin/utilities/bulk-bills?bill=${s.parentId}` : "/dashboard/admin/utilities/bulk-bills";
    case "STOCK_IN":
    case "STOCK_OPENING":
    case "SUPPLY_USAGE":
    case "STOCK_ADJUSTMENT":
      return stockItemHref(s);
    case "SHOP_SALE":
      return s ? `/dashboard/admin/pos/sales/${s.id}` : null;
    case "OPENING_BALANCES":
    case "OPENING_CATCH_UP":
      return "/dashboard/admin/accounting/system-start#balances";
    case "SHOP_ACCOUNT_PAYMENT":
      return s?.parentId ? `/dashboard/admin/pos/ledger/${s.parentId}` : "/dashboard/admin/pos";
    default:
      return null;
  }
}

// ------------------------------------------------------- Opening Balances

export type OpeningSource = {
  id: string;
  label: string;
  detail?: string | null;
  date?: string | null;
  amount: number;
  href?: string | null;
};

export type OpeningLine = {
  key: string;
  label: string;
  group: "ASSET" | "LIABILITY";
  side: "DEBIT" | "CREDIT";
  amount: number;
  suggested: number;
  edited: boolean;
  sources: OpeningSource[];
  sourceCount: number;
  notes: string[];
};

export type ReopenedOpening = {
  id: string;
  createdAt: string;
  reversedAt: string | null;
  reason: string | null;
  totalAmount: number;
};

export type OpeningBalancesView =
  | { status: "NOT_STARTED"; booksStartDate: null; history: ReopenedOpening[] }
  | {
      status: "DRAFT";
      booksStartDate: string;
      lines: OpeningLine[];
      totals: { debit: number; credit: number };
      equity: { side: "DEBIT" | "CREDIT"; amount: number } | null;
      canConfirm: boolean;
      warnings: string[];
      history: ReopenedOpening[];
    }
  | {
      status: "CONFIRMED";
      booksStartDate: string;
      entry: { id: string; date: string; memo: string; totalAmount: number; createdAt: string; createdById: string | null };
      lines: { ledgerAccountId: string; name: string; code: string | null; kind: LedgerAccountKind; memo: string | null; debit: number; credit: number }[];
      catchUps: { id: string; date: string; memo: string; totalAmount: number }[];
      history: ReopenedOpening[];
    };

// ---------------------------------------------------------------- Reports

export type BooksMeta = {
  booksStartDate: string | null;
  openingBalancesConfirmed: boolean;
  openingEntryId: string | null;
};

export type StatementRow = {
  ledgerAccountId: string;
  name: string;
  code: string | null;
  systemKey: string | null;
  amount: number;
};

export type BalanceSheetReport = BooksMeta & {
  asOfDay: string;
  yearStart: string;
  assets: { rows: StatementRow[]; total: number };
  liabilities: { rows: StatementRow[]; total: number };
  equity: { rows: StatementRow[]; profitOfEarlierYears: number; profitThisYear: number; total: number };
  totals: { assets: number; liabilitiesAndEquity: number };
  difference: number;
  balanced: boolean;
};

export type PnlRow = StatementRow & { previous: number | null };
export type PnlSection = { rows: PnlRow[]; total: number; previous: number | null };

export type ProfitAndLossReport = BooksMeta & {
  fromDay: string;
  toDay: string;
  previousDays: { from: string; to: string } | null;
  revenue: PnlSection;
  costOfSales: PnlSection;
  grossProfit: { amount: number; previous: number | null };
  expenses: PnlSection;
  netProfit: { amount: number; previous: number | null };
  highlights: {
    serviceFees: number;
    ownerServiceCharges: number;
    utilityProfit: number;
    shopGrossProfit: number;
    stockLosses: number;
  };
};

export type ExpensesReport = BooksMeta & {
  fromDay: string;
  toDay: string;
  buildingId: string | null;
  buildings: { id: string; name: string }[];
  total: number;
  byCategory: { ledgerAccountId: string; name: string; code: string | null; categoryNames: string[]; amount: number; share: number }[];
  byBuilding: {
    buildingId: string | null;
    name: string;
    amount: number;
    share: number;
    categories: { ledgerAccountId: string; name: string; amount: number }[];
  }[];
};

export type TrialBalanceReport = BooksMeta & {
  asOfDay: string;
  rows: {
    ledgerAccountId: string;
    name: string;
    code: string | null;
    kind: LedgerAccountKind;
    systemKey: string | null;
    cashAndBankAccountId: string | null;
    totalDebit: number;
    totalCredit: number;
    debit: number;
    credit: number;
  }[];
  totals: { debit: number; credit: number };
  difference: number;
  balanced: boolean;
};

export type HealthCheckReport = BooksMeta & {
  checkedAt: string;
  tolerance: number;
  mismatches: number;
  rows: {
    key: string;
    label: string;
    expected: number;
    actual: number;
    difference: number;
    ok: boolean;
    ledgerAccountId?: string | null;
    href?: string | null;
  }[];
};

export const REPORT_KEYS = {
  opening: ["accounting", "opening-balances"] as const,
  balanceSheet: (asOf: string) => ["accounting", "reports", "balance-sheet", asOf] as const,
  pnl: (from: string, to: string, compare: boolean) => ["accounting", "reports", "pnl", from, to, compare] as const,
  expenses: (from: string, to: string, buildingId: string) => ["accounting", "reports", "expenses", from, to, buildingId] as const,
  trialBalance: (asOf: string) => ["accounting", "reports", "trial-balance", asOf] as const,
  health: ["accounting", "reports", "health-check"] as const,
};
