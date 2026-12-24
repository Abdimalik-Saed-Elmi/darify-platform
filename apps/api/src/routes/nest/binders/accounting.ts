import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { AccountingModule } from "@/business/books/accounting/accounting.module";
import { ACCOUNTING_READ_ROUTES } from "@/business/books/accounting/presentation/accounting.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

/** The reads of the books NestJS serves, in Accounting.Routes.ts's order. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const accountingReadRoutes = (): BoundRoute[] => Object.values(ACCOUNTING_READ_ROUTES).map((path) => ({ path, method: RequestMethod.GET }));

/**
 * THE BOOKS (ADR-060, lane 1). admin/index.ts mounted Accounting.Routes.ts at /accounting with no gate of its own, and no other
 * mount has it: the chain is the admin mount's guards alone.
 */
export const accountingBinder: AreaBinder = {
  area: "books accounting",
  modules: () => [AccountingModule.register()],
  bind(ctx) {
    const chain = ctx.legacyChain(ctx.adminChain);
    ctx.gateway.use(undecodableParamOf(chain, [ACCOUNTING_READ_ROUTES.LEDGER_ACCOUNT_HISTORY, ACCOUNTING_READ_ROUTES.JOURNAL_ENTRY]));
    ctx.consumer.apply(chain).forRoutes(...accountingReadRoutes());
  },
};
