import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { InvoicesModule } from "@/business/pm/invoices/invoices.module";
import {
  INVOICE_AUTO_GENERATE_ROUTES,
  INVOICE_BULK_GENERATE_ROUTES,
  INVOICE_BULK_PREVIEW_ROUTES,
  INVOICE_BY_ID_ROUTES,
  INVOICE_CANCEL_ROUTES,
  INVOICE_KPIS_ROUTES,
  INVOICE_PAY_WAAFI_ROUTES,
  INVOICE_REMINDER_CONTEXT_ROUTES,
  INVOICE_SEND_REMINDER_ROUTES,
  INVOICE_WAAFI_CANCEL_ROUTES,
  INVOICE_WAAFI_SETTLE_ROUTES,
  INVOICE_WAAFI_STATUS_ROUTES,
  INVOICES_ROUTES,
  WAAFIPAY_AVAILABILITY_ROUTES,
} from "@/business/pm/invoices/presentation/invoices.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";

/** #222: the invoice routes NestJS serves on a mount. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const invoiceRoutesOf = (mount: Mount): BoundRoute[] => [
  { path: INVOICE_KPIS_ROUTES[mount], method: RequestMethod.GET },
  { path: INVOICE_BULK_PREVIEW_ROUTES[mount], method: RequestMethod.GET },
  { path: INVOICES_ROUTES[mount], method: RequestMethod.GET },
  { path: INVOICE_REMINDER_CONTEXT_ROUTES[mount], method: RequestMethod.GET },
  { path: INVOICE_SEND_REMINDER_ROUTES[mount], method: RequestMethod.POST },
  { path: INVOICE_CANCEL_ROUTES[mount], method: RequestMethod.POST },
  { path: INVOICE_BY_ID_ROUTES[mount], method: RequestMethod.GET },
  { path: INVOICE_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  // ADR-060: the writes, which ran behind the same chain.
  { path: INVOICE_BULK_GENERATE_ROUTES[mount], method: RequestMethod.POST },
  { path: INVOICE_AUTO_GENERATE_ROUTES[mount], method: RequestMethod.POST },
  { path: INVOICES_ROUTES[mount], method: RequestMethod.POST },
  { path: INVOICE_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
  { path: INVOICE_PAY_WAAFI_ROUTES[mount], method: RequestMethod.POST },
  { path: INVOICE_WAAFI_STATUS_ROUTES[mount], method: RequestMethod.GET },
  { path: INVOICE_WAAFI_CANCEL_ROUTES[mount], method: RequestMethod.POST },
  { path: INVOICE_WAAFI_SETTLE_ROUTES[mount], method: RequestMethod.POST },
];

/**
 * #222 (P3 M02): PM'S INVOICES. Financial.Routes.ts, mounted on both mounts, ran `requirePmForWrites("/financial/invoices")`
 * on /invoices before any handler, so each route's chain is its mount's guards and then that gate, on BOTH mounts. The
 * gate's layer named no :param; the route's layer decoded :invoiceId after it, so an undecodable one met the whole chain.
 */
export const invoicesBinder: AreaBinder = {
  area: "P3 M02 invoices",
  modules: () => [InvoicesModule.register()],
  bind(ctx) {
    const pmInvoices = requirePmForWrites("/financial/invoices") as express.RequestHandler;
    const chains = {
      admin: ctx.legacyChain([...ctx.adminChain, pmInvoices]),
      manager: ctx.legacyChain([...ctx.managerChain, pmInvoices]),
    };
    for (const mount of ["admin", "manager"] as const) {
      ctx.gateway.use(undecodableParamOf(chains[mount], [INVOICE_REMINDER_CONTEXT_ROUTES[mount], INVOICE_SEND_REMINDER_ROUTES[mount], INVOICE_CANCEL_ROUTES[mount], INVOICE_PAY_WAAFI_ROUTES[mount], INVOICE_WAAFI_STATUS_ROUTES[mount], INVOICE_WAAFI_CANCEL_ROUTES[mount], INVOICE_WAAFI_SETTLE_ROUTES[mount], INVOICE_BY_ID_ROUTES[mount]]));
      ctx.consumer.apply(chains[mount]).forRoutes(...invoiceRoutesOf(mount));
    }
    // GET /financial/waafipay/availability stood on the same router outside /invoices: the mount's guards and no gate.
    ctx.consumer.apply(ctx.legacyChain(ctx.adminChain)).forRoutes({ path: WAAFIPAY_AVAILABILITY_ROUTES.admin, method: RequestMethod.GET });
    ctx.consumer.apply(ctx.legacyChain(ctx.managerChain)).forRoutes({ path: WAAFIPAY_AVAILABILITY_ROUTES.manager, method: RequestMethod.GET });
  },
};
