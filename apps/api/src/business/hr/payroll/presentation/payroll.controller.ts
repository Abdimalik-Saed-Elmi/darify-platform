import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import {
  payrollCreateSchema,
  payrollUpdateSchema,
  bulkProcessPayrollSchema,
  bulkPaySalarySchema,
  payrollLineUpdateSchema,
  paySalarySchema,
} from "@/validation/admin/hrm/HrmValidation";
import { PAYROLL_HANDLERS, type PayrollHandlers } from "../application/payroll";
import {
  PAYROLLS_ROUTE,
  PAYROLL_BY_ID_ROUTE,
  PAYROLL_PROCESS_ROUTE,
  PAYROLL_PAY_SALARY_ROUTE,
  PAYROLL_LINE_BY_ID_ROUTE,
  PAYROLL_LINE_RECALCULATE_ROUTE,
  PAYROLL_LINE_PROCESS_ROUTE,
  PAYROLL_LINE_PAY_SALARY_ROUTE,
  PAYSLIPS_ROUTE,
  PAYSLIP_BY_ID_ROUTE,
} from "./payroll.routes";

/**
 * PAYROLLS AND PAYSLIPS ON NESTJS (ADR-060): the last routes of Hrm.Routes.ts, on the admin mount only. The order below is
 * the router's own.
 */
@Controller()
export class PayrollController {
  constructor(@Inject(PAYROLL_HANDLERS) private readonly handlers: PayrollHandlers) {}

  /** GET /hrm/payrolls. */
  @Get(PAYROLLS_ROUTE)
  listPayrolls(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPayrolls(req as never, res as never);
  }

  /** POST /hrm/payrolls. */
  @Input({ body: payrollCreateSchema })
  @Post(PAYROLLS_ROUTE)
  createPayroll(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createPayroll(req as never, res as never);
  }

  /** GET /hrm/payrolls/:payrollId. */
  @Get(PAYROLL_BY_ID_ROUTE)
  getPayrollById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPayrollById(req as never, res as never);
  }

  /** PUT /hrm/payrolls/:payrollId. */
  @Input({ body: payrollUpdateSchema })
  @Put(PAYROLL_BY_ID_ROUTE)
  updatePayroll(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updatePayroll(req as never, res as never);
  }

  /** DELETE /hrm/payrolls/:payrollId. */
  @Delete(PAYROLL_BY_ID_ROUTE)
  deletePayroll(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deletePayroll(req as never, res as never);
  }

  /** POST /hrm/payrolls/:payrollId/process. */
  @Input({ body: bulkProcessPayrollSchema })
  @Post(PAYROLL_PROCESS_ROUTE)
  bulkProcessPayrollLines(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.bulkProcessPayrollLines(req as never, res as never);
  }

  /** POST /hrm/payrolls/:payrollId/pay-salary. */
  @Input({ body: bulkPaySalarySchema })
  @Post(PAYROLL_PAY_SALARY_ROUTE)
  bulkPaySalaryPayrollLines(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.bulkPaySalaryPayrollLines(req as never, res as never);
  }

  /** GET /hrm/payrolls/:payrollId/lines/:lineId. */
  @Get(PAYROLL_LINE_BY_ID_ROUTE)
  getPayrollLineById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPayrollLineById(req as never, res as never);
  }

  /** POST /hrm/payrolls/:payrollId/lines/:lineId/recalculate. */
  @Post(PAYROLL_LINE_RECALCULATE_ROUTE)
  recalculatePayrollLine(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recalculatePayrollLine(req as never, res as never);
  }

  /** POST /hrm/payrolls/:payrollId/lines/:lineId/process. */
  @Post(PAYROLL_LINE_PROCESS_ROUTE)
  processPayrollLine(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.processPayrollLine(req as never, res as never);
  }

  /** PUT /hrm/payrolls/:payrollId/lines/:lineId. */
  @Input({ body: payrollLineUpdateSchema })
  @Put(PAYROLL_LINE_BY_ID_ROUTE)
  updatePayrollLine(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updatePayrollLine(req as never, res as never);
  }

  /** POST /hrm/payrolls/:payrollId/lines/:lineId/pay-salary. */
  @Input({ body: paySalarySchema })
  @Post(PAYROLL_LINE_PAY_SALARY_ROUTE)
  paySalaryPayrollLine(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.paySalaryPayrollLine(req as never, res as never);
  }

  /** DELETE /hrm/payrolls/:payrollId/lines/:lineId. */
  @Delete(PAYROLL_LINE_BY_ID_ROUTE)
  deletePayrollLine(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deletePayrollLine(req as never, res as never);
  }

  /** GET /hrm/payslips. */
  @Get(PAYSLIPS_ROUTE)
  listPayslips(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPayslips(req as never, res as never);
  }

  /** GET /hrm/payslips/:payslipId. */
  @Get(PAYSLIP_BY_ID_ROUTE)
  getPayslipById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPayslipById(req as never, res as never);
  }
}
