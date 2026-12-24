/**
 * PAYROLLS AND PAYSLIPS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions Hrm.Routes.ts called, UNCHANGED and where they were
 * (src/controller/admin/hrm/PayrollController.ts). Each reads the request and writes the response itself, so every check
 * runs in the same order, with the same transactions, postings and answers. The controller is given them by token and
 * never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/payroll.ts), as the router file and its mount owned it.
 */
export const PAYROLL_HANDLERS = Symbol("PAYROLL_HANDLERS");

export type PayrollHandler = (req: never, res: never) => Promise<unknown>;

export interface PayrollHandlers {
  listPayrolls: PayrollHandler;
  createPayroll: PayrollHandler;
  getPayrollById: PayrollHandler;
  updatePayroll: PayrollHandler;
  deletePayroll: PayrollHandler;
  bulkProcessPayrollLines: PayrollHandler;
  bulkPaySalaryPayrollLines: PayrollHandler;
  getPayrollLineById: PayrollHandler;
  recalculatePayrollLine: PayrollHandler;
  processPayrollLine: PayrollHandler;
  updatePayrollLine: PayrollHandler;
  paySalaryPayrollLine: PayrollHandler;
  deletePayrollLine: PayrollHandler;
  listPayslips: PayrollHandler;
  getPayslipById: PayrollHandler;
}
