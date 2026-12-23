import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { UtilityChargesModule } from "@/business/pm/utility-charges/utility-charges.module";
import {
  UTILITY_CHARGES_ROUTES,
  UTILITY_CHARGE_BULK_ROUTES,
  UTILITY_CHARGE_BY_ID_ROUTES,
  UTILITY_CHARGE_INVOICE_PENDING_ROUTES,
  UTILITY_CHARGE_REPORT_ROUTES,
  UTILITY_CHARGE_UNITS_ROUTES,
} from "@/business/pm/utility-charges/presentation/utility-charges.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";

/** The Utility Charge routes NestJS serves on a mount, in Financial.Routes.ts's order. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const utilityChargeRoutesOf = (mount: Mount): BoundRoute[] => [
  { path: UTILITY_CHARGE_UNITS_ROUTES[mount], method: RequestMethod.GET },
  { path: UTILITY_CHARGE_REPORT_ROUTES[mount], method: RequestMethod.GET },
  { path: UTILITY_CHARGES_ROUTES[mount], method: RequestMethod.GET },
  { path: UTILITY_CHARGE_BULK_ROUTES[mount], method: RequestMethod.POST },
  { path: UTILITY_CHARGE_INVOICE_PENDING_ROUTES[mount], method: RequestMethod.POST },
  { path: UTILITY_CHARGES_ROUTES[mount], method: RequestMethod.POST },
  { path: UTILITY_CHARGE_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
];

/**
 * UTILITY CHARGES (ADR-060, lane 1). Financial.Routes.ts, mounted on both mounts, ran
 * `requirePmForWrites("/financial/utility-charges")` on /utility-charges before any handler, so each route's chain is its
 * mount's guards and then that gate, on BOTH mounts. The gate's layer named no :param; the route's layer decoded
 * :chargeId after it, so an undecodable one met the whole chain.
 */
export const utilityChargesBinder: AreaBinder = {
  area: "pm utility charges",
  modules: () => [UtilityChargesModule.register()],
  bind(ctx) {
    const pmUtilityCharges = requirePmForWrites("/financial/utility-charges") as express.RequestHandler;
    const chains = {
      admin: ctx.legacyChain([...ctx.adminChain, pmUtilityCharges]),
      manager: ctx.legacyChain([...ctx.managerChain, pmUtilityCharges]),
    };
    for (const mount of ["admin", "manager"] as const) {
      ctx.gateway.use(undecodableParamOf(chains[mount], [UTILITY_CHARGE_BY_ID_ROUTES[mount]]));
      ctx.consumer.apply(chains[mount]).forRoutes(...utilityChargeRoutesOf(mount));
    }
  },
};
