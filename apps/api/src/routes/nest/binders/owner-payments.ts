import { RequestMethod } from "@nestjs/common";
import { OwnerPaymentsModule } from "@/business/pm/owner-payments/owner-payments.module";
import { OWNER_PAYMENTS_ROUTES } from "@/business/pm/owner-payments/presentation/owner-payments.routes";
import type { AreaBinder } from "./index";

/**
 * THE OWNERS WITH THEIR BALANCES (ADR-060, lane 1). admin/index.ts and Manager.Routes.ts mounted this router at
 * /financial/owner-payments ahead of /financial, with no gate of its own: the chain is the mount's guards alone.
 */
export const ownerPaymentsBinder: AreaBinder = {
  area: "pm owner payments",
  modules: () => [OwnerPaymentsModule.register()],
  bind(ctx) {
    ctx.consumer.apply(ctx.legacyChain(ctx.adminChain)).forRoutes({ path: OWNER_PAYMENTS_ROUTES.admin, method: RequestMethod.GET });
    ctx.consumer.apply(ctx.legacyChain(ctx.managerChain)).forRoutes({ path: OWNER_PAYMENTS_ROUTES.manager, method: RequestMethod.GET });
  },
};
