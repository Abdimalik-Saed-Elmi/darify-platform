import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { SupplierAccountsModule } from "@/business/stock/supplier-accounts/supplier-accounts.module";
import {
  SUPPLIER_ACCOUNT_BILLS_ROUTE,
  SUPPLIER_ACCOUNT_BY_ID_ROUTE,
  SUPPLIER_ACCOUNT_PAYOUTS_ROUTE,
  SUPPLIER_ACCOUNTS_ROUTE,
  SUPPLIER_BILL_CANCEL_ROUTE,
  SUPPLIER_BILL_PAYMENTS_ROUTE,
  SUPPLIER_PAYMENT_CANCEL_ROUTE,
} from "@/business/stock/supplier-accounts/presentation/supplier-accounts.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

const { GET, POST } = RequestMethod;

/** Every route of SupplierAccount.Routes.ts, in its order, each pair bound EXACTLY ONCE, HEAD not of its own. */
const ROUTES: BoundRoute[] = [
  { path: SUPPLIER_ACCOUNTS_ROUTE, method: GET },
  { path: SUPPLIER_BILL_PAYMENTS_ROUTE, method: POST },
  { path: SUPPLIER_BILL_CANCEL_ROUTE, method: POST },
  { path: SUPPLIER_PAYMENT_CANCEL_ROUTE, method: POST },
  { path: SUPPLIER_ACCOUNT_BY_ID_ROUTE, method: GET },
  { path: SUPPLIER_ACCOUNT_BILLS_ROUTE, method: POST },
  { path: SUPPLIER_ACCOUNT_PAYOUTS_ROUTE, method: POST },
];

/**
 * SUPPLIER ACCOUNTS (ADR-060, lane 3). Express mounted the router at /admin/supplier-accounts behind the admin mount's guards
 * and no gate of its own. Every :param is in the router, so an undecodable one met the mount's guards alone.
 */
export const supplierAccountsBinder: AreaBinder = {
  area: "lane 3: Supplier accounts",
  modules: () => [SupplierAccountsModule.register()],
  bind(ctx) {
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, ROUTES.map((r) => r.path).filter((path) => path.includes(":"))));
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...ROUTES);
  },
};
