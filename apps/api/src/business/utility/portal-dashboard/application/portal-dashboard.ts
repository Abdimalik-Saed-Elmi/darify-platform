/**
 * THE SERVICE PROVIDER PORTAL'S DASHBOARD ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express routers called, UNCHANGED and where they were (src/controller/utility).
 * Each reads the request and writes the response itself, so every check runs in the same order with the same answers. The
 * controller is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chains are the
 * composition root's (src/routes/nest/binders/reports.ts).
 */
export const PORTAL_DASHBOARD_HANDLERS = Symbol("PORTAL_DASHBOARD_HANDLERS");

export type PortalDashboardHandler = (req: never, res: never) => Promise<unknown>;

export interface PortalDashboardHandlers {
  getUtilityDashboard: PortalDashboardHandler;
}
