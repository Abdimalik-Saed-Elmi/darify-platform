import { RequestMethod } from "@nestjs/common";
import { ManagerFinancialsModule } from "@/business/pm/manager-financials/manager-financials.module";
import { MANAGER_FINANCIALS_ROUTE } from "@/business/pm/manager-financials/presentation/manager-financials.routes";
import type { AreaBinder } from "./index";

/** THE MANAGER'S FINANCIALS (ADR-060, lane 1). Manager.Routes.ts registered it behind the mount's guards and no gate of its own. */
export const managerFinancialsBinder: AreaBinder = {
  area: "pm manager financials",
  modules: () => [ManagerFinancialsModule.register()],
  bind(ctx) {
    ctx.consumer.apply(ctx.legacyChain(ctx.managerChain)).forRoutes({ path: MANAGER_FINANCIALS_ROUTE, method: RequestMethod.GET });
  },
};
