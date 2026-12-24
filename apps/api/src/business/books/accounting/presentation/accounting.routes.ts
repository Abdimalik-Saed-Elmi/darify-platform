/**
 * The paths NestJS serves for the books, written ONCE. The controller registers them and the composition root
 * (src/routes/nest/binders/accounting.ts) puts the admin mount's legacy guard chain in front of exactly these paths.
 *
 * The admin mount only: building managers have no access to accounting.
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

/** The saves, each with its method in ./accounting-writes.controller.ts and in the binder. */
export const ACCOUNTING_WRITE_ROUTES = {
  SETTINGS: "api/v1/admin/accounting/settings",
  CATCH_UP: "api/v1/admin/accounting/catch-up",
  SYSTEM_START_CHANGE: "api/v1/admin/accounting/system-start/change",
  PAYMENT_SPLIT: "api/v1/admin/accounting/payments/:paymentId/split",
  LEDGER_ACCOUNTS: "api/v1/admin/accounting/ledger-accounts",
  LEDGER_ACCOUNT_BY_ID: "api/v1/admin/accounting/ledger-accounts/:ledgerAccountId",
  LEDGER_ACCOUNT_OPENING: "api/v1/admin/accounting/ledger-accounts/:ledgerAccountId/opening",
  MANUAL_JOURNALS: "api/v1/admin/accounting/manual-journals",
  MANUAL_JOURNAL_REVERSE: "api/v1/admin/accounting/manual-journals/:entryId/reverse",
  OPENING_BALANCES_CONFIRM: "api/v1/admin/accounting/opening-balances/confirm",
  OPENING_BALANCES_REOPEN: "api/v1/admin/accounting/opening-balances/reopen",
} as const;
