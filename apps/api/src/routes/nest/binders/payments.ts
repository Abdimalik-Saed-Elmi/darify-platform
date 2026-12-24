import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { PaymentsModule } from "@/business/pm/payments/payments.module";
import {
  PAYMENT_BY_ID_ROUTES,
  PAYMENT_CANCEL_ROUTES,
  PAYMENT_RECEIPT_CONTEXT_ROUTES,
  PAYMENT_REFUND_WAAFI_ROUTES,
  PAYMENT_SEND_RECEIPT_ROUTES,
  PAYMENTS_BULK_ROUTES,
  PAYMENTS_ROUTES,
  TENANT_PAYMENT_CONTEXT_ROUTES,
} from "@/business/pm/payments/presentation/payments.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";

/** The Payment routes NestJS serves on a mount, in Financial.Routes.ts's order. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const paymentRoutesOf = (mount: Mount): BoundRoute[] => [
  { path: PAYMENTS_ROUTES[mount], method: RequestMethod.GET },
  { path: PAYMENTS_BULK_ROUTES[mount], method: RequestMethod.POST },
  { path: PAYMENTS_ROUTES[mount], method: RequestMethod.POST },
  { path: PAYMENT_BY_ID_ROUTES[mount], method: RequestMethod.GET },
  { path: PAYMENT_CANCEL_ROUTES[mount], method: RequestMethod.POST },
  { path: PAYMENT_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
  { path: PAYMENT_RECEIPT_CONTEXT_ROUTES[mount], method: RequestMethod.GET },
  { path: PAYMENT_SEND_RECEIPT_ROUTES[mount], method: RequestMethod.POST },
  { path: PAYMENT_REFUND_WAAFI_ROUTES[mount], method: RequestMethod.POST },
];

/**
 * TENANT PAYMENTS (ADR-060, lane 1). Financial.Routes.ts, mounted on both mounts, ran
 * `requirePmForWrites("/financial/payments")` on /payments before any handler, so each route's chain is its mount's
 * guards and then that gate, on BOTH mounts. The gate's layer named no :param; the route's layer decoded :paymentId
 * after it, so an undecodable one met the whole chain. /tenants/:tenantId/payment-context was outside the gate: its mount's guards
 * alone.
 */
export const paymentsBinder: AreaBinder = {
  area: "pm payments",
  modules: () => [PaymentsModule.register()],
  bind(ctx) {
    const pmPayments = requirePmForWrites("/financial/payments") as express.RequestHandler;
    const chains = {
      admin: ctx.legacyChain([...ctx.adminChain, pmPayments]),
      manager: ctx.legacyChain([...ctx.managerChain, pmPayments]),
    };
    for (const mount of ["admin", "manager"] as const) {
      ctx.gateway.use(undecodableParamOf(chains[mount], [PAYMENT_CANCEL_ROUTES[mount], PAYMENT_RECEIPT_CONTEXT_ROUTES[mount], PAYMENT_SEND_RECEIPT_ROUTES[mount], PAYMENT_REFUND_WAAFI_ROUTES[mount], PAYMENT_BY_ID_ROUTES[mount]]));
      ctx.consumer.apply(chains[mount]).forRoutes(...paymentRoutesOf(mount));
      ctx.gateway.use(undecodableParamOf(ctx.chains[mount], [TENANT_PAYMENT_CONTEXT_ROUTES[mount]]));
      ctx.consumer.apply(ctx.chains[mount]).forRoutes({ path: TENANT_PAYMENT_CONTEXT_ROUTES[mount], method: RequestMethod.GET });
    }
  },
};
