import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { PayrollModule } from "@/business/hr/payroll/payroll.module";
import {
  PAYROLLS_ROUTE,
  PAYROLL_BY_ID_ROUTE,
  PAYROLL_LINE_BY_ID_ROUTE,
  PAYROLL_LINE_PAY_SALARY_ROUTE,
  PAYROLL_LINE_PROCESS_ROUTE,
  PAYROLL_LINE_RECALCULATE_ROUTE,
  PAYROLL_PAY_SALARY_ROUTE,
  PAYROLL_PROCESS_ROUTE,
  PAYSLIPS_ROUTE,
  PAYSLIP_BY_ID_ROUTE,
} from "@/business/hr/payroll/presentation/payroll.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

const { DELETE, GET, POST, PUT } = RequestMethod;

/** The routes Hrm.Routes.ts served for payrolls and payslips, in its order, each pair bound EXACTLY ONCE, HEAD not of its own. */
const ROUTES: BoundRoute[] = [
  { path: PAYROLLS_ROUTE, method: GET },
  { path: PAYROLLS_ROUTE, method: POST },
  { path: PAYROLL_BY_ID_ROUTE, method: GET },
  { path: PAYROLL_BY_ID_ROUTE, method: PUT },
  { path: PAYROLL_BY_ID_ROUTE, method: DELETE },
  { path: PAYROLL_PROCESS_ROUTE, method: POST },
  { path: PAYROLL_PAY_SALARY_ROUTE, method: POST },
  { path: PAYROLL_LINE_BY_ID_ROUTE, method: GET },
  { path: PAYROLL_LINE_RECALCULATE_ROUTE, method: POST },
  { path: PAYROLL_LINE_PROCESS_ROUTE, method: POST },
  { path: PAYROLL_LINE_BY_ID_ROUTE, method: PUT },
  { path: PAYROLL_LINE_PAY_SALARY_ROUTE, method: POST },
  { path: PAYROLL_LINE_BY_ID_ROUTE, method: DELETE },
  { path: PAYSLIPS_ROUTE, method: GET },
  { path: PAYSLIP_BY_ID_ROUTE, method: GET },
];

/**
 * PAYROLLS AND PAYSLIPS (ADR-060, lane 3). Express mounted the HRM router at /admin/hrm behind the admin mount's guards and
 * no gate of its own. Every :param was in the router, so an undecodable one met the mount's guards alone.
 */
export const payrollBinder: AreaBinder = {
  area: "lane 3: Payrolls and payslips",
  modules: () => [PayrollModule.register()],
  bind(ctx) {
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [...new Set(ROUTES.map((r) => r.path))].filter((path) => path.includes(":"))));
    ctx.consumer.apply(ctx.chains.admin).forRoutes(...ROUTES);
  },
};
