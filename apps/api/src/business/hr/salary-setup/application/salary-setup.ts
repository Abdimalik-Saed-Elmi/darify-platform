/**
 * ALLOWANCES, DEDUCTIONS, SALARY STRUCTURES AND SALARY ADVANCES ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions Hrm.Routes.ts called, UNCHANGED and where they were (src/controller/admin/hrm). Each reads
 * the request and writes the response itself, so every check runs in the same order, with the same transactions, postings
 * and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the guard
 * chain is the composition root's (src/routes/nest/binders/salary-setup.ts), as the router file and its mount owned it.
 */
export const SALARY_SETUP_HANDLERS = Symbol("SALARY_SETUP_HANDLERS");

export type SalarySetupHandler = (req: never, res: never) => Promise<unknown>;

export interface SalarySetupHandlers {
  listAllowances: SalarySetupHandler;
  createAllowance: SalarySetupHandler;
  getAllowanceById: SalarySetupHandler;
  updateAllowance: SalarySetupHandler;
  deleteAllowance: SalarySetupHandler;
  listDeductions: SalarySetupHandler;
  createDeduction: SalarySetupHandler;
  getDeductionById: SalarySetupHandler;
  updateDeduction: SalarySetupHandler;
  deleteDeduction: SalarySetupHandler;
  listSalaryStructures: SalarySetupHandler;
  createSalaryStructure: SalarySetupHandler;
  getSalaryStructureById: SalarySetupHandler;
  updateSalaryStructure: SalarySetupHandler;
  deleteSalaryStructure: SalarySetupHandler;
  listAdvances: SalarySetupHandler;
  createAdvance: SalarySetupHandler;
  getAdvanceById: SalarySetupHandler;
  deleteAdvance: SalarySetupHandler;
}
