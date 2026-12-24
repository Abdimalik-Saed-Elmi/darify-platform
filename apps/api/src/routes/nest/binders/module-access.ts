import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { ModuleAccessModule } from "@/platform/entitlements/module-access.module";
import { MODULE_ACCESS_ROUTE, USER_MODULE_ACCESS_ROUTE } from "@/platform/entitlements/presentation/module-access.routes";
import type { AreaBinder } from "./index";

/** A COMPANY'S MODULE ACCESS, layer 2 (ADR-060, lane 4): /admin/module-access behind the admin mount's guards and nothing more. */
export const moduleAccessBinder: AreaBinder = {
  area: "lane 4: module access",
  modules: () => [ModuleAccessModule.register()],
  bind(ctx) {
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [USER_MODULE_ACCESS_ROUTE]));
    ctx.consumer.apply(ctx.chains.admin).forRoutes({ path: MODULE_ACCESS_ROUTE, method: RequestMethod.GET }, { path: USER_MODULE_ACCESS_ROUTE, method: RequestMethod.PUT });
  },
};
