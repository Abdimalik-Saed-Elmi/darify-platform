/**
 * The default Chart of Accounts and the pure rules around it (no Prisma).
 *
 * Built-in Ledger Accounts are addressed in code by a stable SYSTEM_ACCOUNT key
 * (never by name — Companies may rename them). Each Cash & Bank Account has its
 * own asset Ledger Account. Company-added accounts connect by kind.
 */
import { JournalRuleError, type LedgerAccountKind } from "./journal-rules";

export const SYSTEM_ACCOUNT = {
  // Assets
  RENT_RECEIVABLE: "RENT_RECEIVABLE",
  OWNER_RECEIVABLE: "OWNER_RECEIVABLE",
  SHOP_RECEIVABLE: "SHOP_RECEIVABLE",
  SALARY_ADVANCES: "SALARY_ADVANCES",
  STOCK_SUPPLIES: "STOCK_SUPPLIES",
  STOCK_SHOP: "STOCK_SHOP",
  // Liabilities
  SECURITY_DEPOSITS_HELD: "SECURITY_DEPOSITS_HELD",
  OWNER_FUNDS_PAYABLE: "OWNER_FUNDS_PAYABLE",
  UNCOLLECTED_OWNER_RENT: "UNCOLLECTED_OWNER_RENT",
  OWED_TO_UTILITY_PROVIDERS: "OWED_TO_UTILITY_PROVIDERS",
  UNCOLLECTED_SUPPLIER_UTILITY: "UNCOLLECTED_SUPPLIER_UTILITY",
  LOANS: "LOANS",
  // Equity
  CAPITAL: "CAPITAL",
  OPENING_BALANCES: "OPENING_BALANCES",
  RETAINED_EARNINGS: "RETAINED_EARNINGS",
  // Revenue
  RENT_INCOME: "RENT_INCOME",
  SERVICE_FEE_INCOME: "SERVICE_FEE_INCOME",
  OWNER_SERVICE_CHARGE_INCOME: "OWNER_SERVICE_CHARGE_INCOME",
  UTILITY_INCOME: "UTILITY_INCOME",
  SHOP_SALES: "SHOP_SALES",
  OTHER_INCOME: "OTHER_INCOME",
  // Expenses
  COST_OF_SHOP_SALES: "COST_OF_SHOP_SALES",
  SUPPLIES_USED: "SUPPLIES_USED",
  REPAIRS_MAINTENANCE: "REPAIRS_MAINTENANCE",
  SALARIES: "SALARIES",
  UTILITY_PURCHASES: "UTILITY_PURCHASES",
  OFFICE: "OFFICE",
  STOCK_LOSSES: "STOCK_LOSSES",
  OTHER_EXPENSES: "OTHER_EXPENSES",
} as const;

export type SystemAccountKey = (typeof SYSTEM_ACCOUNT)[keyof typeof SYSTEM_ACCOUNT];

export type BuiltInAccount = {
  key: SystemAccountKey;
  kind: LedgerAccountKind;
  code: string;
  name: string;
  /** What fills it — the "Connected to" label. */
  connectedTo: string;
};

/** Bump when DEFAULT_CHART gains or renames accounts, so existing Companies are topped up lazily. */
export const CHART_OF_ACCOUNTS_VERSION = 5;

export const DEFAULT_CHART: BuiltInAccount[] = [
  // The key keeps its first name (stored on rows); the account holds everything an Invoice bills.
  { key: "RENT_RECEIVABLE", kind: "ASSET", code: "1100", name: "Tenant Receivable", connectedTo: "Invoices (rent, Security Deposits, Utility Charges) and Payments" },
  { key: "OWNER_RECEIVABLE", kind: "ASSET", code: "1110", name: "Owner Receivable", connectedTo: "Owner Invoices and their payments" },
  { key: "SHOP_RECEIVABLE", kind: "ASSET", code: "1120", name: "Shop Receivable", connectedTo: "Shop sales on account and Shop Account payments" },
  { key: "SALARY_ADVANCES", kind: "ASSET", code: "1130", name: "Salary Advances", connectedTo: "Salary advances and their recovery in Payroll" },
  { key: "STOCK_SUPPLIES", kind: "ASSET", code: "1200", name: "Stock – Supplies", connectedTo: "Supply Stock In, usage and Stock Adjustments" },
  { key: "STOCK_SHOP", kind: "ASSET", code: "1210", name: "Stock – Shop", connectedTo: "Shop Stock In, Shop sales and Stock Adjustments" },
  { key: "SECURITY_DEPOSITS_HELD", kind: "LIABILITY", code: "2000", name: "Security Deposits Held", connectedTo: "Security Deposits on Invoices, refunds and deductions" },
  { key: "OWNER_FUNDS_PAYABLE", kind: "LIABILITY", code: "2100", name: "Owner Funds Payable", connectedTo: "Owner Ledger: rent share, Payouts, Top-ups and Owner Charges" },
  { key: "UNCOLLECTED_OWNER_RENT", kind: "LIABILITY", code: "2110", name: "Uncollected Owner Rent", connectedTo: "Invoices and Payments on Owners’ Units" },
  { key: "OWED_TO_UTILITY_PROVIDERS", kind: "LIABILITY", code: "2200", name: "Owed to Suppliers", connectedTo: "Supplier Bills, Bulk Utility Bills, Suppliers' utility share collected, and Supplier payouts" },
  { key: "UNCOLLECTED_SUPPLIER_UTILITY", kind: "LIABILITY", code: "2210", name: "Uncollected Supplier Utility", connectedTo: "Suppliers' share of Utility Charges on unpaid Invoices" },
  { key: "LOANS", kind: "LIABILITY", code: "2300", name: "Loans", connectedTo: "Manual entry only" },
  { key: "CAPITAL", kind: "EQUITY", code: "3000", name: "Capital", connectedTo: "Manual entry only" },
  { key: "OPENING_BALANCES", kind: "EQUITY", code: "3100", name: "Opening Balances", connectedTo: "Opening Balances at the Books Start Date" },
  { key: "RETAINED_EARNINGS", kind: "EQUITY", code: "3200", name: "Retained Earnings", connectedTo: "Profit kept from earlier periods" },
  { key: "RENT_INCOME", kind: "REVENUE", code: "4000", name: "Rent Income", connectedTo: "Invoices (Company-owned Units)" },
  { key: "SERVICE_FEE_INCOME", kind: "REVENUE", code: "4100", name: "Service Fee Income", connectedTo: "Payments on Owners’ Units" },
  { key: "OWNER_SERVICE_CHARGE_INCOME", kind: "REVENUE", code: "4200", name: "Owner Service Charge Income", connectedTo: "Owner Invoices" },
  { key: "UTILITY_INCOME", kind: "REVENUE", code: "4300", name: "Service Income", connectedTo: "Utility Charges on Invoices" },
  { key: "SHOP_SALES", kind: "REVENUE", code: "4400", name: "Shop Sales", connectedTo: "Shop sales" },
  { key: "OTHER_INCOME", kind: "REVENUE", code: "4900", name: "Other Income", connectedTo: "Income types and Manual Journals" },
  { key: "COST_OF_SHOP_SALES", kind: "EXPENSE", code: "5000", name: "Cost of Shop Sales", connectedTo: "Shop sales (batch cost)" },
  { key: "SUPPLIES_USED", kind: "EXPENSE", code: "5100", name: "Supplies Used", connectedTo: "Supply usage" },
  { key: "REPAIRS_MAINTENANCE", kind: "EXPENSE", code: "5200", name: "Repairs & Maintenance", connectedTo: "Expenses and Supply usage for Maintenance Requests" },
  { key: "SALARIES", kind: "EXPENSE", code: "5300", name: "Salaries", connectedTo: "Payroll" },
  { key: "UTILITY_PURCHASES", kind: "EXPENSE", code: "5400", name: "Service Purchases", connectedTo: "Bulk Utility Bills" },
  { key: "OFFICE", kind: "EXPENSE", code: "5500", name: "Office", connectedTo: "Expenses" },
  { key: "STOCK_LOSSES", kind: "EXPENSE", code: "5600", name: "Stock Losses", connectedTo: "Stock Adjustments" },
  { key: "OTHER_EXPENSES", kind: "EXPENSE", code: "5900", name: "Other Expenses", connectedTo: "Expenses" },
];

/** Built-in expense accounts that are also offered as Expense Categories. */
export const OFFERED_EXPENSE_CATEGORY_KEYS: SystemAccountKey[] = [
  "REPAIRS_MAINTENANCE",
  "OFFICE",
  "OTHER_EXPENSES",
];

export const CHART_GROUPS: { kind: LedgerAccountKind; label: string }[] = [
  { kind: "ASSET", label: "Assets" },
  { kind: "LIABILITY", label: "Liabilities" },
  { kind: "EQUITY", label: "Equity" },
  { kind: "REVENUE", label: "Revenue" },
  { kind: "EXPENSE", label: "Expenses" },
];

export const LEDGER_ACCOUNT_KINDS = CHART_GROUPS.map((g) => g.kind);

export function ledgerAccountUniqueKey(
  companyId: string,
  account: { systemKey?: string | null; cashAndBankAccountId?: string | null; customId?: string },
): string {
  if (account.systemKey) return `${companyId}:${account.systemKey}`;
  if (account.cashAndBankAccountId) return `${companyId}:cash:${account.cashAndBankAccountId}`;
  return `${companyId}:custom:${account.customId}`;
}

export type LedgerAccountSeed = {
  uniqueKey: string;
  kind: LedgerAccountKind;
  name: string;
  code: string | null;
  systemKey: string | null;
  cashAndBankAccountId: string | null;
  isBuiltIn: boolean;
  /** The Book (brief 8 contract A7); omitted for the Company's own Book. */
  bookRef?: string;
};

/**
 * Ledger Accounts to create so a Company has the whole default chart plus one
 * per Cash & Bank Account. `existing` = uniqueKeys already there (idempotent).
 */
export function planChartSeed(
  companyId: string,
  input: { existing: string[]; cashAndBankAccountIds: string[] },
): LedgerAccountSeed[] {
  const have = new Set(input.existing);
  const out: LedgerAccountSeed[] = [];
  for (const a of DEFAULT_CHART) {
    const uniqueKey = ledgerAccountUniqueKey(companyId, { systemKey: a.key });
    if (have.has(uniqueKey)) continue;
    out.push({
      uniqueKey,
      kind: a.kind,
      name: a.name,
      code: a.code,
      systemKey: a.key,
      cashAndBankAccountId: null,
      isBuiltIn: true,
    });
  }
  for (const id of input.cashAndBankAccountIds) {
    const seed = cashAndBankLedgerSeed(companyId, id);
    if (!have.has(seed.uniqueKey)) out.push(seed);
  }
  return out;
}

/** Built-in names changed in a chart version: [key, old default name, version that renamed it]. */
const RENAMED_DEFAULTS: [SystemAccountKey, string, number][] = [
  ["RENT_RECEIVABLE", "Rent Receivable", 3],
  ["OWED_TO_UTILITY_PROVIDERS", "Owed to Utility Providers", 3],
  // Brief 16 U3 (the owner's Utility to Service rename): the name only; key, code and kind are unchanged.
  ["UTILITY_INCOME", "Utility Income", 5],
  ["UTILITY_PURCHASES", "Utility Purchases", 5],
];

/**
 * Built-in accounts to rename for a Company last seeded at `fromVersion`: only
 * those still carrying the old default name (a Company's own rename is kept).
 */
export function planChartRenames(
  fromVersion: number,
  accounts: { id: string; systemKey: string | null; name: string }[],
): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (const [key, oldName, version] of RENAMED_DEFAULTS) {
    if (fromVersion >= version) continue;
    const account = accounts.find((a) => a.systemKey === key);
    const name = builtInAccount(key)?.name;
    if (account && name && account.name === oldName) out.push({ id: account.id, name });
  }
  return out;
}

/** The asset Ledger Account mirroring one Cash & Bank Account (its name is read from the account). */
export function cashAndBankLedgerSeed(companyId: string, accountId: string): LedgerAccountSeed {
  return {
    uniqueKey: ledgerAccountUniqueKey(companyId, { cashAndBankAccountId: accountId }),
    kind: "ASSET",
    name: "Cash & Bank",
    code: null,
    systemKey: null,
    cashAndBankAccountId: accountId,
    isBuiltIn: true,
  };
}

const BUILT_IN_BY_KEY = new Map(DEFAULT_CHART.map((a) => [a.key as string, a]));

export function builtInAccount(key: string | null | undefined): BuiltInAccount | undefined {
  return key ? BUILT_IN_BY_KEY.get(key) : undefined;
}

/** The "Connected to" label: what fills this Ledger Account. */
export function connectedToLabel(
  account: { kind: LedgerAccountKind; systemKey?: string | null; cashAndBankAccountId?: string | null },
  context: { cashAndBankName?: string | null } = {},
): string {
  const builtIn = builtInAccount(account.systemKey);
  if (builtIn) return builtIn.connectedTo;
  if (account.cashAndBankAccountId) {
    return context.cashAndBankName
      ? `Cash & Bank Account “${context.cashAndBankName}”`
      : "Cash & Bank Account";
  }
  if (account.kind === "EXPENSE") return "Expense Categories";
  if (account.kind === "REVENUE") return "Income types";
  return "Manual Journals only";
}

const squash = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");

const EXPENSE_ALIASES: Record<string, SystemAccountKey> = {
  repairs: "REPAIRS_MAINTENANCE",
  repair: "REPAIRS_MAINTENANCE",
  maintenance: "REPAIRS_MAINTENANCE",
  repairsandmaintenance: "REPAIRS_MAINTENANCE",
  repairandmaintenance: "REPAIRS_MAINTENANCE",
  maintenanceandrepairs: "REPAIRS_MAINTENANCE",
  salaries: "SALARIES",
  salary: "SALARIES",
  wages: "SALARIES",
  salariesandwages: "SALARIES",
  office: "OFFICE",
  officeexpenses: "OFFICE",
  officesupplies: "OFFICE",
  other: "OTHER_EXPENSES",
  others: "OTHER_EXPENSES",
  otherexpenses: "OTHER_EXPENSES",
  misc: "OTHER_EXPENSES",
  miscellaneous: "OTHER_EXPENSES",
  general: "OTHER_EXPENSES",
};

/**
 * Which built-in expense account an existing Expense Category of this name
 * means, or null (it then becomes its own Company-added expense Ledger Account).
 */
export function matchBuiltInExpenseAccount(name: string): SystemAccountKey | null {
  return EXPENSE_ALIASES[squash(name)] ?? null;
}

const KIND_DIGIT: Record<LedgerAccountKind, number> = {
  ASSET: 1,
  LIABILITY: 2,
  EQUITY: 3,
  REVENUE: 4,
  EXPENSE: 5,
};

/** Next free code in the kind's range (1xxx assets … 5xxx expenses), in steps of 10. */
export function nextAccountCode(kind: LedgerAccountKind, codes: (string | null | undefined)[]): string {
  const base = KIND_DIGIT[kind] * 1000;
  const used = codes
    .map((c) => Number(c))
    .filter((n) => Number.isInteger(n) && n >= base && n < base + 1000);
  if (used.length === 0) return String(base);
  return String(Math.min(Math.max(...used) + 10, base + 999));
}

/** Validate a new Company-added Ledger Account. */
export function planLedgerAccountInput(input: { name?: unknown; kind?: unknown }): {
  name: string;
  kind: LedgerAccountKind;
} {
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  if (!name) throw new JournalRuleError("Ledger Account name is required");
  if (name.length > 80) throw new JournalRuleError("Ledger Account name is at most 80 characters");
  const kind = String(input.kind ?? "") as LedgerAccountKind;
  if (!LEDGER_ACCOUNT_KINDS.includes(kind)) {
    throw new JournalRuleError("Choose the kind: asset, liability, equity, revenue or expense");
  }
  return { name, kind };
}

/** Validate a rename. */
export function planLedgerAccountName(name: unknown): string {
  return planLedgerAccountInput({ name, kind: "ASSET" }).name;
}
