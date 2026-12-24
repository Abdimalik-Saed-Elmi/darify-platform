/**
 * The paths NestJS serves for what a salary is made of - allowances, deductions, salary structures and salary advances -
 * written ONCE (ADR-060). The controller registers them and src/routes/nest/binders/salary-setup.ts puts the admin mount's
 * guards in front of exactly these paths. Payrolls and payslips stay on Express (src/routes/admin/hrm/Hrm.Routes.ts).
 */
export const ALLOWANCES_ROUTE = "api/v1/admin/hrm/allowances";
export const ALLOWANCE_BY_ID_ROUTE = "api/v1/admin/hrm/allowances/:allowanceId";
export const DEDUCTIONS_ROUTE = "api/v1/admin/hrm/deductions";
export const DEDUCTION_BY_ID_ROUTE = "api/v1/admin/hrm/deductions/:deductionId";
export const SALARY_STRUCTURES_ROUTE = "api/v1/admin/hrm/salary-structures";
export const SALARY_STRUCTURE_BY_ID_ROUTE = "api/v1/admin/hrm/salary-structures/:structureId";
export const ADVANCES_ROUTE = "api/v1/admin/hrm/advances";
export const ADVANCE_BY_ID_ROUTE = "api/v1/admin/hrm/advances/:advanceId";
