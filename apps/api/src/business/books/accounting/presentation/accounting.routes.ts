/**
 * The paths NestJS serves for the books, written ONCE. The controller registers them and the composition root
 * (src/routes/nest/binders/accounting.ts) puts the admin mount's legacy guard chain in front of exactly these paths.
 *
 * The admin mount only: building managers have no access to accounting. The saves of /accounting are still Express's
 * (src/routes/admin/accounting/Accounting.Routes.ts).
 */
export const ACCOUNTING_READ_ROUTES = {
  SETTINGS: "api/v1/admin/accounting/settings",
  SYSTEM_START_PREVIEW: "api/v1/admin/accounting/system-start/preview",
  SYSTEM_START_CHANGE_PREVIEW: "api/v1/admin/accounting/system-start/change-preview",
  CHART: "api/v1/admin/accounting/chart",
  TENANT_BALANCES: "api/v1/admin/accounting/tenant-balances",
  TENANT_RECEIVABLE: "api/v1/admin/accounting/tenant-receivable",
  SPLIT_PROBLEMS: "api/v1/admin/accounting/split-problems",
  LEDGER_ACCOUNTS: "api/v1/admin/accounting/ledger-accounts",
  LEDGER_ACCOUNT_HISTORY: "api/v1/admin/accounting/ledger-accounts/:ledgerAccountId/history",
  JOURNAL_ENTRY: "api/v1/admin/accounting/journal-entries/:entryId",
  MANUAL_JOURNALS: "api/v1/admin/accounting/manual-journals",
  OPENING_BALANCES: "api/v1/admin/accounting/opening-balances",
  BALANCE_SHEET: "api/v1/admin/accounting/reports/balance-sheet",
  PROFIT_AND_LOSS: "api/v1/admin/accounting/reports/profit-and-loss",
  EXPENSES_BREAKDOWN: "api/v1/admin/accounting/reports/expenses",
  TRIAL_BALANCE: "api/v1/admin/accounting/reports/trial-balance",
  HEALTH_CHECK: "api/v1/admin/accounting/reports/health-check",
} as const;
