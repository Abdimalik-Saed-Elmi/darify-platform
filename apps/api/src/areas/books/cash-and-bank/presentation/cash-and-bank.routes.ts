/**
 * The paths NestJS serves for the books area's Cash & Bank core, written ONCE (issue #205, P3 M01). The controller
 * registers them and the composition root (src/routes/nest/binders/cash-and-bank.ts) puts each mount's legacy guard
 * chain in front of exactly these paths, so a path cannot be served without its guards by being spelt twice:
 *
 *   /admin/financial/{accounts,payment-methods,bank-deposits}     the admin mount's guards
 *   /manager/financial/{accounts,payment-methods,bank-deposits}   the manager mount's guards
 *
 * Express mounted them through Financial.Routes.ts at /financial on both mounts (src/routes/admin/index.ts,
 * Manager.Routes.ts), behind the mount's guards alone: none of the thirteen routes had requirePmForWrites, whose
 * five path prefixes are the router's Property Management writes. Every other /financial route stays on Express.
 */
export const ACCOUNTS_ROUTES = {
  admin: "api/v1/admin/financial/accounts",
  manager: "api/v1/manager/financial/accounts",
} as const;

export const ACCOUNT_BY_ID_ROUTES = {
  admin: "api/v1/admin/financial/accounts/:accountId",
  manager: "api/v1/manager/financial/accounts/:accountId",
} as const;

export const ACCOUNT_OPENING_BALANCE_ROUTES = {
  admin: "api/v1/admin/financial/accounts/:accountId/opening-balance",
  manager: "api/v1/manager/financial/accounts/:accountId/opening-balance",
} as const;

export const PAYMENT_METHODS_ROUTES = {
  admin: "api/v1/admin/financial/payment-methods",
  manager: "api/v1/manager/financial/payment-methods",
} as const;

export const PAYMENT_METHOD_BY_ID_ROUTES = {
  admin: "api/v1/admin/financial/payment-methods/:methodId",
  manager: "api/v1/manager/financial/payment-methods/:methodId",
} as const;

export const BANK_DEPOSITS_ROUTES = {
  admin: "api/v1/admin/financial/bank-deposits",
  manager: "api/v1/manager/financial/bank-deposits",
} as const;

export const BANK_DEPOSIT_BY_ID_ROUTES = {
  admin: "api/v1/admin/financial/bank-deposits/:depositId",
  manager: "api/v1/manager/financial/bank-deposits/:depositId",
} as const;
