import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { AuditLogModule } from "@/platform/audit-log/audit-log.module";
import {
  AUDIT_LOG_BY_ID_ROUTE,
  AUDIT_LOGS_BY_ENTITY_ROUTE,
  AUDIT_LOGS_BY_USER_ROUTE,
  AUDIT_LOGS_ROUTE,
  AUDIT_STATS_ROUTE,
  COMPANY_AUDIT_LOGS_ROUTE,
  COMPANY_AUDIT_STATS_ROUTE,
} from "@/platform/audit-log/presentation/audit-log.routes";
import type { AreaBinder } from "./index";

const { DELETE, GET } = RequestMethod;

/** THE AUDIT LOG (ADR-060, lane 4): /admin/audit-logs behind the admin mount's guards, /global/audit-logs behind the global mount's, and nothing more. */
export const auditLogBinder: AreaBinder = {
  area: "lane 4: the audit log",
  modules: () => [AuditLogModule.register()],
  bind(ctx) {
    ctx.gateway.use(undecodableParamOf(ctx.chains.global, [AUDIT_LOGS_BY_ENTITY_ROUTE, AUDIT_LOGS_BY_USER_ROUTE, AUDIT_LOG_BY_ID_ROUTE]));
    ctx.consumer.apply(ctx.chains.admin).forRoutes({ path: COMPANY_AUDIT_LOGS_ROUTE, method: GET }, { path: COMPANY_AUDIT_STATS_ROUTE, method: GET });
    ctx.consumer.apply(ctx.chains.global).forRoutes(
      { path: AUDIT_LOGS_ROUTE, method: GET },
      { path: AUDIT_STATS_ROUTE, method: GET },
      { path: AUDIT_LOGS_BY_ENTITY_ROUTE, method: GET },
      { path: AUDIT_LOGS_BY_USER_ROUTE, method: GET },
      { path: AUDIT_LOG_BY_ID_ROUTE, method: GET },
      { path: AUDIT_LOG_BY_ID_ROUTE, method: DELETE },
    );
  },
};
