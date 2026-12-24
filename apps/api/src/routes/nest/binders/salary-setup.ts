import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { SalarySetupModule } from "@/business/hr/salary-setup/salary-setup.module";
import {
  ADVANCES_ROUTE,
  ADVANCE_BY_ID_ROUTE,
  ALLOWANCES_ROUTE,
  ALLOWANCE_BY_ID_ROUTE,
  DEDUCTIONS_ROUTE,
  DEDUCTION_BY_ID_ROUTE,
  SALARY_STRUCTURES_ROUTE,
  SALARY_STRUCTURE_BY_ID_ROUTE,
} from "@/business/hr/salary-setup/presentation/salary-setup.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

const { DELETE, GET, POST, PUT } = RequestMethod;

/** The routes Hrm.Routes.ts served for these four, in its order, each pair bound EXACTLY ONCE, HEAD not of its own. */
const ROUTES: BoundRoute[] = [
  { path: ALLOWANCES_ROUTE, method: GET },
  { path: ALLOWANCES_ROUTE, method: POST },
  { path: ALLOWANCE_BY_ID_ROUTE, method: GET },
  { path: ALLOWANCE_BY_ID_ROUTE, method: PUT },
  { path: ALLOWANCE_BY_ID_ROUTE, method: DELETE },
  { path: DEDUCTIONS_ROUTE, method: GET },
  { path: DEDUCTIONS_ROUTE, method: POST },
  { path: DEDUCTION_BY_ID_ROUTE, method: GET },
  { path: DEDUCTION_BY_ID_ROUTE, method: PUT },
  { path: DEDUCTION_BY_ID_ROUTE, method: DELETE },
  { path: SALARY_STRUCTURES_ROUTE, method: GET },
  { path: SALARY_STRUCTURES_ROUTE, method: POST },
  { path: SALARY_STRUCTURE_BY_ID_ROUTE, method: GET },
  { path: SALARY_STRUCTURE_BY_ID_ROUTE, method: PUT },
  { path: SALARY_STRUCTURE_BY_ID_ROUTE, method: DELETE },
  { path: ADVANCES_ROUTE, method: GET },
  { path: ADVANCES_ROUTE, method: POST },
  { path: ADVANCE_BY_ID_ROUTE, method: GET },
  { path: ADVANCE_BY_ID_ROUTE, method: DELETE },
];

/**
 * ALLOWANCES, DEDUCTIONS, SALARY STRUCTURES AND SALARY ADVANCES (ADR-060, lane 3). Express mounted the HRM router at
 * /admin/hrm behind the admin mount's guards and no gate of its own. Every :param is in the router, so an undecodable one met
 * the mount's guards alone.
 */
export const salarySetupBinder: AreaBinder = {
  area: "lane 3: Allowances, deductions, salary structures and advances",
  modules: () => [SalarySetupModule.register()],
  bind(ctx) {
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [...new Set(ROUTES.map((r) => r.path))].filter((path) => path.includes(":"))));
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...ROUTES);
  },
};
