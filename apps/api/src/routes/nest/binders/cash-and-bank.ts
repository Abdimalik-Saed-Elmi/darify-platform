import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { CashAndBankModule } from "@/business/books/cash-and-bank/cash-and-bank.module";
import {
  ACCOUNT_BY_ID_ROUTES,
  ACCOUNT_OPENING_BALANCE_ROUTES,
  ACCOUNTS_ROUTES,
  BANK_DEPOSIT_BY_ID_ROUTES,
  BANK_DEPOSITS_ROUTES,
  PAYMENT_METHOD_BY_ID_ROUTES,
  PAYMENT_METHODS_ROUTES,
} from "@/business/books/cash-and-bank/presentation/cash-and-bank.routes";
import type { BoundRoute } from "./chain";
import type { AreaBinder } from "./index";

/**
 * #205 (P3 M01): the Cash & Bank core - the thirteen routes of /financial/accounts, /financial/payment-methods and
 * /financial/bank-deposits that Financial.Routes.ts served on each mount, behind the mount's guards alone (none had
 * requirePmForWrites). Each pair bound EXACTLY ONCE, HEAD not of its own - as facilityRoutesOf says.
 */
export function cashAndBankRoutesOf(mount: "admin" | "manager"): BoundRoute[] {
  return [
    { path: ACCOUNTS_ROUTES[mount], method: RequestMethod.GET },
    { path: ACCOUNTS_ROUTES[mount], method: RequestMethod.POST },
    { path: ACCOUNT_BY_ID_ROUTES[mount], method: RequestMethod.GET },
    { path: ACCOUNT_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: ACCOUNT_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
    { path: ACCOUNT_OPENING_BALANCE_ROUTES[mount], method: RequestMethod.POST },
    { path: PAYMENT_METHODS_ROUTES[mount], method: RequestMethod.GET },
    { path: PAYMENT_METHODS_ROUTES[mount], method: RequestMethod.POST },
    { path: PAYMENT_METHOD_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
    { path: PAYMENT_METHOD_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
    { path: BANK_DEPOSITS_ROUTES[mount], method: RequestMethod.GET },
    { path: BANK_DEPOSITS_ROUTES[mount], method: RequestMethod.POST },
    { path: BANK_DEPOSIT_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  ];
}

/** #205: the :params of the Cash & Bank core - each decoded by Financial.Routes.ts's route layer, after the mount's guards. */
export function cashAndBankParamTemplatesOf(mount: "admin" | "manager"): string[] {
  return [ACCOUNT_BY_ID_ROUTES[mount], ACCOUNT_OPENING_BALANCE_ROUTES[mount], PAYMENT_METHOD_BY_ID_ROUTES[mount], BANK_DEPOSIT_BY_ID_ROUTES[mount]];
}

export const cashAndBankBinder: AreaBinder = {
  area: "M01 cash and bank core",
  modules: () => [CashAndBankModule.register()],
  bind: (ctx) => {
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, cashAndBankParamTemplatesOf("admin")));
    ctx.gateway.use(undecodableParamOf(ctx.chains.manager, cashAndBankParamTemplatesOf("manager")));
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...cashAndBankRoutesOf("admin"));
    ctx.consumer.apply(ctx.chains.manager).forRoutes(...cashAndBankRoutesOf("manager"));
  },
};
