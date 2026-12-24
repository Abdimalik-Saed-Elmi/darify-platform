import { Module, type DynamicModule } from "@nestjs/common";
import { getUtilityDashboard } from "@/controller/utility/UtilityPortalController";
import { PORTAL_DASHBOARD_HANDLERS, type PortalDashboardHandlers } from "./application/portal-dashboard";
import { PortalDashboardController } from "./presentation/portal-dashboard.controller";

/** The handlers, bound to the port by token. */
export const portalDashboardHandlers: PortalDashboardHandlers = {
  getUtilityDashboard,
} as unknown as PortalDashboardHandlers;

/** THE SERVICE PROVIDER PORTAL'S DASHBOARD (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class PortalDashboardModule {
  static register(): DynamicModule {
    return {
      module: PortalDashboardModule,
      controllers: [PortalDashboardController],
      providers: [{ provide: PORTAL_DASHBOARD_HANDLERS, useValue: portalDashboardHandlers }],
    };
  }
}
