import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { AutomationModule } from "@/platform/automation/automation.module";
import { AUTOMATION_JOBS_ROUTE, AUTOMATION_RUN_ROUTE } from "@/platform/automation/presentation/automation.routes";
import type { AreaBinder } from "./index";

/** A COMPANY'S AUTOMATION JOBS (ADR-060, lane 4): /admin/automation behind the admin mount's guards and nothing more. */
export const automationBinder: AreaBinder = {
  area: "lane 4: the automation jobs",
  modules: () => [AutomationModule.register()],
  bind(ctx) {
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [AUTOMATION_RUN_ROUTE]));
    ctx.consumer.apply(ctx.chains.admin).forRoutes({ path: AUTOMATION_JOBS_ROUTE, method: RequestMethod.GET }, { path: AUTOMATION_RUN_ROUTE, method: RequestMethod.POST });
  },
};
