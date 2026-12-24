import { Module, type DynamicModule } from "@nestjs/common";
import {
  listPayrolls,
  createPayroll,
  getPayrollById,
  updatePayroll,
  deletePayroll,
  bulkProcessPayrollLines,
  bulkPaySalaryPayrollLines,
  getPayrollLineById,
  recalculatePayrollLine,
  processPayrollLine,
  updatePayrollLine,
  paySalaryPayrollLine,
  deletePayrollLine,
  listPayslips,
  getPayslipById,
} from "@/controller/admin/hrm/PayrollController";
import { PAYROLL_HANDLERS, type PayrollHandlers } from "./application/payroll";
import { PayrollController } from "./presentation/payroll.controller";

/** The handlers, bound to the port by token. */
export const payrollHandlers: PayrollHandlers = {
  listPayrolls,
  createPayroll,
  getPayrollById,
  updatePayroll,
  deletePayroll,
  bulkProcessPayrollLines,
  bulkPaySalaryPayrollLines,
  getPayrollLineById,
  recalculatePayrollLine,
  processPayrollLine,
  updatePayrollLine,
  paySalaryPayrollLine,
  deletePayrollLine,
  listPayslips,
  getPayslipById,
} as unknown as PayrollHandlers;

/**
 * HR'S PAYROLL MODULE (ADR-060). It registers the routes and nothing in front of them: the guard chain (the admin
 * mount's) is the composition root's, exactly as the Express mount owned it.
 */
@Module({})
export class PayrollModule {
  static register(): DynamicModule {
    return {
      module: PayrollModule,
      controllers: [PayrollController],
      providers: [{ provide: PAYROLL_HANDLERS, useValue: payrollHandlers }],
    };
  }
}
