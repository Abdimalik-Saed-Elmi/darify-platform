import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { OwnerInvoicesModule } from "@/business/pm/owner-invoices/owner-invoices.module";
import {
  OWNER_INVOICES_ROUTES,
  OWNER_INVOICE_BY_ID_ROUTES,
  OWNER_INVOICE_CANCEL_ROUTES,
  OWNER_INVOICE_DRAFT_ROUTES,
  OWNER_INVOICE_GENERATE_PREVIEW_ROUTES,
  OWNER_INVOICE_GENERATE_ROUTES,
  OWNER_INVOICE_KPIS_ROUTES,
  OWNER_INVOICE_MESSAGE_CONTEXT_ROUTES,
  OWNER_INVOICE_PAYMENTS_ROUTES,
  OWNER_INVOICE_PAYMENT_BY_ID_ROUTES,
  OWNER_INVOICE_PAYMENT_CANCEL_ROUTES,
  OWNER_INVOICE_PAYMENT_LIST_ROUTES,
  OWNER_INVOICE_PAYMENT_MESSAGE_CONTEXT_ROUTES,
  OWNER_INVOICE_PAYMENT_SEND_ROUTES,
  OWNER_INVOICE_SEND_ROUTES,
} from "@/business/pm/owner-invoices/presentation/owner-invoices.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";

/** The Owner Invoice routes NestJS serves on a mount, in Financial.Routes.ts's order. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const ownerInvoiceRoutesOf = (mount: Mount): BoundRoute[] => [
  { path: OWNER_INVOICE_KPIS_ROUTES[mount], method: RequestMethod.GET },
  { path: OWNER_INVOICE_DRAFT_ROUTES[mount], method: RequestMethod.GET },
  { path: OWNER_INVOICE_GENERATE_PREVIEW_ROUTES[mount], method: RequestMethod.GET },
  { path: OWNER_INVOICE_GENERATE_ROUTES[mount], method: RequestMethod.POST },
  { path: OWNER_INVOICES_ROUTES[mount], method: RequestMethod.GET },
  { path: OWNER_INVOICES_ROUTES[mount], method: RequestMethod.POST },
  { path: OWNER_INVOICE_BY_ID_ROUTES[mount], method: RequestMethod.GET },
  { path: OWNER_INVOICE_CANCEL_ROUTES[mount], method: RequestMethod.POST },
  { path: OWNER_INVOICE_PAYMENTS_ROUTES[mount], method: RequestMethod.POST },
  { path: OWNER_INVOICE_MESSAGE_CONTEXT_ROUTES[mount], method: RequestMethod.GET },
  { path: OWNER_INVOICE_SEND_ROUTES[mount], method: RequestMethod.POST },
];

/** The routes of their payments, in the same router's order. */
export const ownerInvoicePaymentRoutesOf = (mount: Mount): BoundRoute[] => [
  { path: OWNER_INVOICE_PAYMENT_LIST_ROUTES[mount], method: RequestMethod.GET },
  { path: OWNER_INVOICE_PAYMENT_BY_ID_ROUTES[mount], method: RequestMethod.GET },
  { path: OWNER_INVOICE_PAYMENT_CANCEL_ROUTES[mount], method: RequestMethod.POST },
  { path: OWNER_INVOICE_PAYMENT_MESSAGE_CONTEXT_ROUTES[mount], method: RequestMethod.GET },
  { path: OWNER_INVOICE_PAYMENT_SEND_ROUTES[mount], method: RequestMethod.POST },
];

/**
 * OWNER INVOICES (ADR-060, lane 1). Financial.Routes.ts, mounted on both mounts, ran
 * `requirePmForWrites("/financial/owner-invoices")` on /owner-invoices before any handler, so each route's chain is its
 * mount's guards and then that gate, on BOTH mounts. The gate's layer named no :param; the route's layer decoded
 * :ownerInvoiceId after it, so an undecodable one met the whole chain. /owner-invoice-payments has the same chain with
 * its own gate, `requirePmForWrites("/financial/owner-invoice-payments")`, and :paymentId.
 */
export const ownerInvoicesBinder: AreaBinder = {
  area: "pm owner invoices",
  modules: () => [OwnerInvoicesModule.register()],
  bind(ctx) {
    const pmOwnerInvoices = requirePmForWrites("/financial/owner-invoices") as express.RequestHandler;
    const chains = {
      admin: ctx.legacyChain([...ctx.adminChain, pmOwnerInvoices]),
      manager: ctx.legacyChain([...ctx.managerChain, pmOwnerInvoices]),
    };
    const pmOwnerInvoicePayments = requirePmForWrites("/financial/owner-invoice-payments") as express.RequestHandler;
    const paymentChains = {
      admin: ctx.legacyChain([...ctx.adminChain, pmOwnerInvoicePayments]),
      manager: ctx.legacyChain([...ctx.managerChain, pmOwnerInvoicePayments]),
    };
    for (const mount of ["admin", "manager"] as const) {
      ctx.gateway.use(undecodableParamOf(chains[mount], [OWNER_INVOICE_CANCEL_ROUTES[mount], OWNER_INVOICE_PAYMENTS_ROUTES[mount], OWNER_INVOICE_MESSAGE_CONTEXT_ROUTES[mount], OWNER_INVOICE_SEND_ROUTES[mount], OWNER_INVOICE_BY_ID_ROUTES[mount]]));
      ctx.consumer.apply(chains[mount]).forRoutes(...ownerInvoiceRoutesOf(mount));
      ctx.gateway.use(undecodableParamOf(paymentChains[mount], [OWNER_INVOICE_PAYMENT_CANCEL_ROUTES[mount], OWNER_INVOICE_PAYMENT_MESSAGE_CONTEXT_ROUTES[mount], OWNER_INVOICE_PAYMENT_SEND_ROUTES[mount], OWNER_INVOICE_PAYMENT_BY_ID_ROUTES[mount]]));
      ctx.consumer.apply(paymentChains[mount]).forRoutes(...ownerInvoicePaymentRoutesOf(mount));
    }
  },
};
