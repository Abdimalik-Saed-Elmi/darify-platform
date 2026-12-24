/**
 * The paths NestJS serves for payrolls, their lines and the payslips, written ONCE (ADR-060). The controller registers
 * them and src/routes/nest/binders/payroll.ts puts the admin mount's guards in front of exactly these paths.
 */
export const PAYROLLS_ROUTE = "api/v1/admin/hrm/payrolls";
export const PAYROLL_BY_ID_ROUTE = "api/v1/admin/hrm/payrolls/:payrollId";
export const PAYROLL_PROCESS_ROUTE = "api/v1/admin/hrm/payrolls/:payrollId/process";
export const PAYROLL_PAY_SALARY_ROUTE = "api/v1/admin/hrm/payrolls/:payrollId/pay-salary";
export const PAYROLL_LINE_BY_ID_ROUTE = "api/v1/admin/hrm/payrolls/:payrollId/lines/:lineId";
export const PAYROLL_LINE_RECALCULATE_ROUTE = "api/v1/admin/hrm/payrolls/:payrollId/lines/:lineId/recalculate";
export const PAYROLL_LINE_PROCESS_ROUTE = "api/v1/admin/hrm/payrolls/:payrollId/lines/:lineId/process";
export const PAYROLL_LINE_PAY_SALARY_ROUTE = "api/v1/admin/hrm/payrolls/:payrollId/lines/:lineId/pay-salary";
export const PAYSLIPS_ROUTE = "api/v1/admin/hrm/payslips";
export const PAYSLIP_BY_ID_ROUTE = "api/v1/admin/hrm/payslips/:payslipId";
