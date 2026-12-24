import { Router } from "express";
import {
  listPayrolls,
  getPayrollById,
  createPayroll,
  updatePayroll,
  deletePayroll,
  getPayrollLineById,
  recalculatePayrollLine,
  processPayrollLine,
  deletePayrollLine,
  listPayslips,
  getPayslipById,
  updatePayrollLine,
  paySalaryPayrollLine,
  bulkProcessPayrollLines,
  bulkPaySalaryPayrollLines,
} from "@/controller/admin/hrm/PayrollController";

const hrmRoutes = Router();

// Designations: #214 (P2-17) - on NestJS (src/business/hr/people, bound by src/routes/nest/binders/hr-people.ts).

// Allowances, deductions, salary structures and advances: ADR-060 - on NestJS (src/business/hr/salary-setup).

// Staff (employees): #214 (P2-17) - on NestJS (src/business/hr/people, bound by src/routes/nest/binders/hr-people.ts).

// Payrolls
hrmRoutes.get("/payrolls", listPayrolls);
hrmRoutes.post("/payrolls", createPayroll);
hrmRoutes.get("/payrolls/:payrollId", getPayrollById);
hrmRoutes.put("/payrolls/:payrollId", updatePayroll);
hrmRoutes.delete("/payrolls/:payrollId", deletePayroll);
hrmRoutes.post("/payrolls/:payrollId/process", bulkProcessPayrollLines);
hrmRoutes.post("/payrolls/:payrollId/pay-salary", bulkPaySalaryPayrollLines);
hrmRoutes.get("/payrolls/:payrollId/lines/:lineId", getPayrollLineById);
hrmRoutes.post(
  "/payrolls/:payrollId/lines/:lineId/recalculate",
  recalculatePayrollLine,
);
hrmRoutes.post(
  "/payrolls/:payrollId/lines/:lineId/process",
  processPayrollLine,
);
hrmRoutes.put(
  "/payrolls/:payrollId/lines/:lineId",
  updatePayrollLine,
);
hrmRoutes.post(
  "/payrolls/:payrollId/lines/:lineId/pay-salary",
  paySalaryPayrollLine,
);
hrmRoutes.delete(
  "/payrolls/:payrollId/lines/:lineId",
  deletePayrollLine,
);

// Payslips
hrmRoutes.get("/payslips", listPayslips);
hrmRoutes.get("/payslips/:payslipId", getPayslipById);

export default hrmRoutes;
