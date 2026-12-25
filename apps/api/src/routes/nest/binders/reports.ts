import { RequestMethod } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type express from "express";
import { ReportsModule } from "@/business/pm/reports/reports.module";
import * as R from "@/business/pm/reports/presentation/reports.routes";
import { PortalDashboardModule } from "@/business/utility/portal-dashboard/portal-dashboard.module";
import { UTILITY_DASHBOARD_ROUTE } from "@/business/utility/portal-dashboard/presentation/portal-dashboard.routes";
import { authorize } from "@/middlewares/auth";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { PlatformReportsModule } from "@/platform/billing/platform-reports/platform-reports.module";
import * as P from "@/platform/billing/platform-reports/presentation/platform-reports.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

const get = (path: string): BoundRoute => ({ path, method: RequestMethod.GET });

/** The 23 routes of Report.Routes.ts, one router on both mounts: every route of the module but the two dashboards. */
const REPORTS = Object.values(R).flatMap((route) => (typeof route === "string" ? [] : [route]));

/**
 * REPORTS AND DASHBOARDS (ADR-060, lane 5): reads only, no :param, no module gate. Each pair is bound EXACTLY ONCE, HEAD not
 * of its own.
 *
 *   /admin/reports      the admin mount's guards                                         (admin/report/Report.Routes.ts)
 *   /manager/reports    the manager mount's guards                                       (the same router)
 *   /admin/dashboard    the admin mount's, then its router's own authenticate and role   (admin/dashboard/DashboardRoutes.ts)
 *   /manager/dashboard  the manager mount's guards                                       (manager/Manager.Routes.ts)
 *   /global/reports     the global mount's guards                                        (global/report/Report.Routes.ts)
 *   /global/dashboard   the global mount's, then its router's own authenticate and role  (global/dashboardRoutes.ts)
 *   /utility/dashboard  the utility mount's guards                                       (utility/index.ts)
 *
 * The two dashboard routers signed the request in a second time. That is kept, with the same step.
 */
export const reportsBinder: AreaBinder = {
  area: "lane 5: Reports and dashboards",
  modules: () => [ReportsModule.register(), PlatformReportsModule.register(), PortalDashboardModule.register()],
  bind(ctx) {
    const chain = (...guards: unknown[]) => ctx.legacyChain(guards as express.RequestHandler[]);
    const platformStaff = checkRole([UserRole.GLOBAL_ADMIN]);
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...REPORTS.map((r) => get(r.admin)));
    ctx.consumer.apply(chain(...ctx.adminChain, ctx.authn, checkRole([UserRole.ADMIN]))).forRoutes(get(R.ADMIN_DASHBOARD_ROUTE));
    ctx.consumer.apply(ctx.chains.manager).forRoutes(...REPORTS.map((r) => get(r.manager)), get(R.MANAGER_DASHBOARD_ROUTE));
    ctx.consumer.apply(ctx.chains.global).forRoutes(get(P.PLATFORM_SUMMARY_REPORT_ROUTE), get(P.COMPANIES_FINANCIALS_REPORT_ROUTE));
    ctx.consumer.apply(chain(ctx.authn, authorize(UserRole.GLOBAL_ADMIN), ctx.authn, platformStaff)).forRoutes(get(P.PLATFORM_DASHBOARD_OVERVIEW_ROUTE), get(P.PLATFORM_DASHBOARD_ROUTE));
    ctx.consumer.apply(chain(ctx.authn, requireWritableCompany, checkRole([UserRole.UTILITY_ADMIN]))).forRoutes(get(UTILITY_DASHBOARD_ROUTE));
  },
};
