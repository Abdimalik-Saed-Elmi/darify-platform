import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { HrPeopleModule } from "@/business/hr/people/people.module";
import { DESIGNATION_BY_ID_ROUTE, DESIGNATIONS_ROUTE, STAFF_BY_ID_ROUTE, STAFF_ROUTE } from "@/business/hr/people/presentation/people.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

/** #214: the routes Hrm.Routes.ts served for designations and staff, in its order. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const hrPeopleRoutes = (): BoundRoute[] => [
  { path: DESIGNATIONS_ROUTE, method: RequestMethod.GET },
  { path: DESIGNATIONS_ROUTE, method: RequestMethod.POST },
  { path: DESIGNATION_BY_ID_ROUTE, method: RequestMethod.GET },
  { path: DESIGNATION_BY_ID_ROUTE, method: RequestMethod.PUT },
  { path: DESIGNATION_BY_ID_ROUTE, method: RequestMethod.DELETE },
  { path: STAFF_ROUTE, method: RequestMethod.GET },
  { path: STAFF_ROUTE, method: RequestMethod.POST },
  { path: STAFF_BY_ID_ROUTE, method: RequestMethod.GET },
  { path: STAFF_BY_ID_ROUTE, method: RequestMethod.PUT },
  { path: STAFF_BY_ID_ROUTE, method: RequestMethod.DELETE },
];

/**
 * #214 (P2-17): HRM PEOPLE. Express mounted the HRM router on the admin mount alone, behind the mount's guards and
 * nothing else:
 *
 *   admin    adminRoutes.use("/hrm", hrmRoutes)                                  (src/routes/admin/index.ts)
 *
 * so each route's chain is the admin mount's guards. The ROUTER's layer decoded :designationId and :employeeId, after
 * those guards (there is no gate between them), so an undecodable one meets the admin chain alone. Allowances,
 * deductions, salary structures and advances are ./salary-setup.ts's (ADR-060); payrolls and payslips are ./payroll.ts's.
 */
export const hrPeopleBinder: AreaBinder = {
  area: "P2-17 hr people",
  modules: () => [HrPeopleModule.register()],
  bind(ctx) {
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [DESIGNATION_BY_ID_ROUTE, STAFF_BY_ID_ROUTE]));
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...hrPeopleRoutes());
  },
};
