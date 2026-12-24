import { Controller, Delete, Get, Inject, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { rentScheduleUpdateSchema } from "@/validation/admin/rent/RentScheduleValidation";
import { LEASE_HANDLERS, type LeaseHandlers } from "../application/leases";
import { LEASE_SCHEDULES_ROUTES, RENT_SCHEDULE_BY_ID_ROUTES } from "./leases.routes";

/**
 * THE RENT PERIODS OF A LEASE, ON NESTJS (ADR-060), on both mounts, through the handlers their Express router called
 * (../application/leases.ts).
 */
@Controller()
export class RentSchedulesController {
  constructor(@Inject(LEASE_HANDLERS) private readonly handlers: LeaseHandlers) {}

  /** GET /leases/:leaseId/schedules (listSchedulesForLease): each rent period with the Invoice that covers it. */
  @Get([LEASE_SCHEDULES_ROUTES.admin, LEASE_SCHEDULES_ROUTES.manager])
  listOfLease(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listSchedulesForLease(req as never, res as never);
  }

  /** PUT /rent-schedules/:scheduleId (updateRentSchedule). */
  @Input({ body: rentScheduleUpdateSchema })
  @Put([RENT_SCHEDULE_BY_ID_ROUTES.admin, RENT_SCHEDULE_BY_ID_ROUTES.manager])
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateRentSchedule(req as never, res as never);
  }

  /** DELETE /rent-schedules/:scheduleId (deleteRentSchedule). */
  @Delete([RENT_SCHEDULE_BY_ID_ROUTES.admin, RENT_SCHEDULE_BY_ID_ROUTES.manager])
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteRentSchedule(req as never, res as never);
  }
}
