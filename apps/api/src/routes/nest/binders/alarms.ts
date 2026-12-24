import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { AlarmsModule } from "@/business/books/alarms/alarms.module";
import { COMPANY_ALARM_SEEN_ROUTE, COMPANY_ALARMS_ROUTE, PLATFORM_ALARM_SEEN_ROUTE, PLATFORM_ALARMS_ROUTE } from "@/business/books/alarms/presentation/alarms.routes";
import type { AreaBinder } from "./index";

const { GET, POST } = RequestMethod;

/** THE ALARM LISTS (ADR-060, lane 4): /admin/alarms behind the admin mount's guards, /global/alarms behind the global mount's, and nothing more. */
export const alarmsBinder: AreaBinder = {
  area: "lane 4: the alarms",
  modules: () => [AlarmsModule.register()],
  bind(ctx) {
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [COMPANY_ALARM_SEEN_ROUTE]));
    ctx.gateway.use(undecodableParamOf(ctx.chains.global, [PLATFORM_ALARM_SEEN_ROUTE]));
    ctx.consumer.apply(ctx.chains.admin).forRoutes({ path: COMPANY_ALARMS_ROUTE, method: GET }, { path: COMPANY_ALARM_SEEN_ROUTE, method: POST });
    ctx.consumer.apply(ctx.chains.global).forRoutes({ path: PLATFORM_ALARMS_ROUTE, method: GET }, { path: PLATFORM_ALARM_SEEN_ROUTE, method: POST });
  },
};
