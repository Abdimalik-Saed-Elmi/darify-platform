import { Router } from "express";
import {
  listDesignations,
  getDesignationById,
  createDesignation,
  updateDesignation,
  deleteDesignation,
} from "@/controller/admin/hrm/DesignationController";
import {
  listAllowances,
  getAllowanceById,
  createAllowance,
  updateAllowance,
  deleteAllowance,
} from "@/controller/admin/hrm/AllowanceController";
import {
  listDeductions,
  getDeductionById,
  createDeduction,
  updateDeduction,
  deleteDeduction,
} from "@/controller/admin/hrm/DeductionController";
import {
  listSalaryStructures,
  getSalaryStructureById,
  createSalaryStructure,
  updateSalaryStructure,
  deleteSalaryStructure,
} from "@/controller/admin/hrm/SalaryStructureController";
import {
  listEmployees,
  getEmployeeById,
  createEmployee,
  updateEmployee,
  deleteEmployee,
} from "@/controller/admin/hrm/EmployeeController";
import {
  listAdvances,
  getAdvanceById,
  createAdvance,
  deleteAdvance,
} from "@/controller/admin/hrm/AdvanceController";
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

// Designations
hrmRoutes.get("/designations", listDesignations);
hrmRoutes.post("/designations", createDesignation);
hrmRoutes.get("/designations/:designationId", getDesignationById);
hrmRoutes.put("/designations/:designationId", updateDesignation);
hrmRoutes.delete("/designations/:designationId", deleteDesignation);

// Allowances
hrmRoutes.get("/allowances", listAllowances);
hrmRoutes.post("/allowances", createAllowance);
hrmRoutes.get("/allowances/:allowanceId", getAllowanceById);
hrmRoutes.put("/allowances/:allowanceId", updateAllowance);
hrmRoutes.delete("/allowances/:allowanceId", deleteAllowance);

// Deductions
hrmRoutes.get("/deductions", listDeductions);
hrmRoutes.post("/deductions", createDeduction);
hrmRoutes.get("/deductions/:deductionId", getDeductionById);
hrmRoutes.put("/deductions/:deductionId", updateDeduction);
hrmRoutes.delete("/deductions/:deductionId", deleteDeduction);

// Salary structures
hrmRoutes.get("/salary-structures", listSalaryStructures);
hrmRoutes.post("/salary-structures", createSalaryStructure);
hrmRoutes.get("/salary-structures/:structureId", getSalaryStructureById);
hrmRoutes.put("/salary-structures/:structureId", updateSalaryStructure);
hrmRoutes.delete("/salary-structures/:structureId", deleteSalaryStructure);

// Staff (employees)
hrmRoutes.get("/staff", listEmployees);
hrmRoutes.post("/staff", createEmployee);
hrmRoutes.get("/staff/:employeeId", getEmployeeById);
hrmRoutes.put("/staff/:employeeId", updateEmployee);
hrmRoutes.delete("/staff/:employeeId", deleteEmployee);

// Advances
hrmRoutes.get("/advances", listAdvances);
hrmRoutes.post("/advances", createAdvance);
hrmRoutes.get("/advances/:advanceId", getAdvanceById);
hrmRoutes.delete("/advances/:advanceId", deleteAdvance);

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
