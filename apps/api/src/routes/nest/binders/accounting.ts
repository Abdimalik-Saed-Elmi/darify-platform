import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { AccountingModule } from "@/business/books/accounting/accounting.module";
import { ACCOUNTING_READ_ROUTES, ACCOUNTING_WRITE_ROUTES } from "@/business/books/accounting/presentation/accounting.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

/** The reads of the books NestJS serves, in Accounting.Routes.ts's order. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const accountingReadRoutes = (): BoundRoute[] => Object.values(ACCOUNTING_READ_ROUTES).map((path) => ({ path, method: RequestMethod.GET }));

/** The saves, in the same router's order. */
export const accountingWriteRoutes = (): BoundRoute[] => [
  { path: ACCOUNTING_WRITE_ROUTES.SETTINGS, method: RequestMethod.PUT },
  { path: ACCOUNTING_WRITE_ROUTES.CATCH_UP, method: RequestMethod.POST },
  { path: ACCOUNTING_WRITE_ROUTES.SYSTEM_START_CHANGE, method: RequestMethod.POST },
  { path: ACCOUNTING_WRITE_ROUTES.PAYMENT_SPLIT, method: RequestMethod.POST },
  { path: ACCOUNTING_WRITE_ROUTES.LEDGER_ACCOUNTS, method: RequestMethod.POST },
  { path: ACCOUNTING_WRITE_ROUTES.LEDGER_ACCOUNT_BY_ID, method: RequestMethod.PATCH },
  { path: ACCOUNTING_WRITE_ROUTES.LEDGER_ACCOUNT_OPENING, method: RequestMethod.PUT },
  { path: ACCOUNTING_WRITE_ROUTES.MANUAL_JOURNALS, method: RequestMethod.POST },
  { path: ACCOUNTING_WRITE_ROUTES.MANUAL_JOURNAL_REVERSE, method: RequestMethod.POST },
  { path: ACCOUNTING_WRITE_ROUTES.OPENING_BALANCES_CONFIRM, method: RequestMethod.POST },
  { path: ACCOUNTING_WRITE_ROUTES.OPENING_BALANCES_REOPEN, method: RequestMethod.POST },
];

/**
 * THE BOOKS (ADR-060, lane 1). admin/index.ts mounted Accounting.Routes.ts at /accounting with no gate of its own, and no other
 * mount has it: the chain is the admin mount's guards alone.
 */
export const accountingBinder: AreaBinder = {
  area: "books accounting",
  modules: () => [AccountingModule.register()],
  bind(ctx) {
    const chain = ctx.legacyChain(ctx.adminChain);
    const routes = [...accountingReadRoutes(), ...accountingWriteRoutes()];
    ctx.gateway.use(undecodableParamOf(chain, routes.map((r) => r.path).filter((path) => path.includes(":"))));
    ctx.consumer.apply(chain).forRoutes(...routes);
  },
};
