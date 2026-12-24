import { Module, type DynamicModule } from "@nestjs/common";
import {
  listAllowances,
  createAllowance,
  getAllowanceById,
  updateAllowance,
  deleteAllowance,
} from "@/controller/admin/hrm/AllowanceController";
import {
  listDeductions,
  createDeduction,
  getDeductionById,
  updateDeduction,
  deleteDeduction,
} from "@/controller/admin/hrm/DeductionController";
import {
  listSalaryStructures,
  createSalaryStructure,
  getSalaryStructureById,
  updateSalaryStructure,
  deleteSalaryStructure,
} from "@/controller/admin/hrm/SalaryStructureController";
import {
  listAdvances,
  createAdvance,
  getAdvanceById,
  deleteAdvance,
} from "@/controller/admin/hrm/AdvanceController";
import { SALARY_SETUP_HANDLERS, type SalarySetupHandlers } from "./application/salary-setup";
import { SalarySetupController } from "./presentation/salary-setup.controller";

/** The handlers, bound to the port by token. */
export const salarySetupHandlers: SalarySetupHandlers = {
  listAllowances,
  createAllowance,
  getAllowanceById,
  updateAllowance,
  deleteAllowance,
  listDeductions,
  createDeduction,
  getDeductionById,
  updateDeduction,
  deleteDeduction,
  listSalaryStructures,
  createSalaryStructure,
  getSalaryStructureById,
  updateSalaryStructure,
  deleteSalaryStructure,
  listAdvances,
  createAdvance,
  getAdvanceById,
  deleteAdvance,
} as unknown as SalarySetupHandlers;

/**
 * HR'S SALARY SETUP MODULE (ADR-060). It registers the routes and nothing in front of them: the guard chain (the admin
 * mount's) is the composition root's, exactly as the Express mount owned it.
 */
@Module({})
export class SalarySetupModule {
  static register(): DynamicModule {
    return {
      module: SalarySetupModule,
      controllers: [SalarySetupController],
      providers: [{ provide: SALARY_SETUP_HANDLERS, useValue: salarySetupHandlers }],
    };
  }
}
