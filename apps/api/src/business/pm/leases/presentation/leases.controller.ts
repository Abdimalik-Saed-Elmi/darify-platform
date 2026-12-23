import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { leaseCreateSchema } from "@/validation/admin/lease/LeaseValidation";
import { LEASE_HANDLERS, type LeaseHandlers } from "../application/leases";
import { TENANT_LEASES_ROUTES, UNIT_LEASES_ROUTES } from "./leases.routes";

/**
 * PM'S LEASES ON NESTJS (ADR-060): the Leases of a Unit and of a Tenant, on both mounts. Each route answers through the
 * handler its Express router called (../application/leases.ts).
 */
@Controller()
export class LeasesController {
  constructor(@Inject(LEASE_HANDLERS) private readonly handlers: LeaseHandlers) {}

  /** GET /units/:unitId/leases (listLeasesForUnit). */
  @Get([UNIT_LEASES_ROUTES.admin, UNIT_LEASES_ROUTES.manager])
  listOfUnit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listLeasesForUnit(req as never, res as never);
  }

  /** POST /units/:unitId/leases (createLeaseForUnit): the Lease, its tenants and its rent periods, in one transaction. */
  @Input({ body: leaseCreateSchema })
  @Post([UNIT_LEASES_ROUTES.admin, UNIT_LEASES_ROUTES.manager])
  createForUnit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createLeaseForUnit(req as never, res as never);
  }

  /** GET /tenants/:tenantId/leases (listLeasesForTenant). */
  @Get([TENANT_LEASES_ROUTES.admin, TENANT_LEASES_ROUTES.manager])
  listOfTenant(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listLeasesForTenant(req as never, res as never);
  }
}
