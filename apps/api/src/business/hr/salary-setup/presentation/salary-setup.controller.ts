import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { SALARY_SETUP_HANDLERS, type SalarySetupHandlers } from "../application/salary-setup";
import {
  ADVANCES_ROUTE,
  ADVANCE_BY_ID_ROUTE,
  ALLOWANCES_ROUTE,
  ALLOWANCE_BY_ID_ROUTE,
  DEDUCTIONS_ROUTE,
  DEDUCTION_BY_ID_ROUTE,
  SALARY_STRUCTURES_ROUTE,
  SALARY_STRUCTURE_BY_ID_ROUTE,
} from "./salary-setup.routes";

/**
 * ALLOWANCES, DEDUCTIONS, SALARY STRUCTURES AND SALARY ADVANCES ON NESTJS (ADR-060): their routes of Hrm.Routes.ts, on the
 * admin mount only. The order below is the router's own.
 */
@Controller()
export class SalarySetupController {
  constructor(@Inject(SALARY_SETUP_HANDLERS) private readonly handlers: SalarySetupHandlers) {}

  /** GET /hrm/allowances. */
  @Get(ALLOWANCES_ROUTE)
  listAllowances(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listAllowances(req as never, res as never);
  }

  /** POST /hrm/allowances. */
  @Post(ALLOWANCES_ROUTE)
  createAllowance(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createAllowance(req as never, res as never);
  }

  /** GET /hrm/allowances/:allowanceId. */
  @Get(ALLOWANCE_BY_ID_ROUTE)
  getAllowanceById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAllowanceById(req as never, res as never);
  }

  /** PUT /hrm/allowances/:allowanceId. */
  @Put(ALLOWANCE_BY_ID_ROUTE)
  updateAllowance(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateAllowance(req as never, res as never);
  }

  /** DELETE /hrm/allowances/:allowanceId. */
  @Delete(ALLOWANCE_BY_ID_ROUTE)
  deleteAllowance(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteAllowance(req as never, res as never);
  }

  /** GET /hrm/deductions. */
  @Get(DEDUCTIONS_ROUTE)
  listDeductions(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listDeductions(req as never, res as never);
  }

  /** POST /hrm/deductions. */
  @Post(DEDUCTIONS_ROUTE)
  createDeduction(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createDeduction(req as never, res as never);
  }

  /** GET /hrm/deductions/:deductionId. */
  @Get(DEDUCTION_BY_ID_ROUTE)
  getDeductionById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getDeductionById(req as never, res as never);
  }

  /** PUT /hrm/deductions/:deductionId. */
  @Put(DEDUCTION_BY_ID_ROUTE)
  updateDeduction(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateDeduction(req as never, res as never);
  }

  /** DELETE /hrm/deductions/:deductionId. */
  @Delete(DEDUCTION_BY_ID_ROUTE)
  deleteDeduction(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteDeduction(req as never, res as never);
  }

  /** GET /hrm/salary-structures. */
  @Get(SALARY_STRUCTURES_ROUTE)
  listSalaryStructures(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listSalaryStructures(req as never, res as never);
  }

  /** POST /hrm/salary-structures. */
  @Post(SALARY_STRUCTURES_ROUTE)
  createSalaryStructure(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createSalaryStructure(req as never, res as never);
  }

  /** GET /hrm/salary-structures/:structureId. */
  @Get(SALARY_STRUCTURE_BY_ID_ROUTE)
  getSalaryStructureById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSalaryStructureById(req as never, res as never);
  }

  /** PUT /hrm/salary-structures/:structureId. */
  @Put(SALARY_STRUCTURE_BY_ID_ROUTE)
  updateSalaryStructure(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateSalaryStructure(req as never, res as never);
  }

  /** DELETE /hrm/salary-structures/:structureId. */
  @Delete(SALARY_STRUCTURE_BY_ID_ROUTE)
  deleteSalaryStructure(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteSalaryStructure(req as never, res as never);
  }

  /** GET /hrm/advances. */
  @Get(ADVANCES_ROUTE)
  listAdvances(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listAdvances(req as never, res as never);
  }

  /** POST /hrm/advances. */
  @Post(ADVANCES_ROUTE)
  createAdvance(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createAdvance(req as never, res as never);
  }

  /** GET /hrm/advances/:advanceId. */
  @Get(ADVANCE_BY_ID_ROUTE)
  getAdvanceById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAdvanceById(req as never, res as never);
  }

  /** DELETE /hrm/advances/:advanceId. */
  @Delete(ADVANCE_BY_ID_ROUTE)
  deleteAdvance(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteAdvance(req as never, res as never);
  }
}
