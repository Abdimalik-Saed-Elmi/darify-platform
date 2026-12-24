import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { leaseTenantCreateSchema, leaseTenantUpdateSchema } from "@/validation/admin/lease/LeaseTenantValidation";
import { LEASE_HANDLERS, type LeaseHandlers } from "../application/leases";
import { LEASE_TENANT_BY_ID_ROUTES, LEASE_TENANTS_ROUTES } from "./leases.routes";

/**
 * THE TENANTS OF A LEASE, AND ONE BY ITS OWN ID, ON NESTJS (ADR-060), on both mounts, through the handlers its Express router called
 * (../application/leases.ts).
 */
@Controller()
export class LeaseTenantsController {
  constructor(@Inject(LEASE_HANDLERS) private readonly handlers: LeaseHandlers) {}

  /** GET /leases/:leaseId/lease-tenants (listLeaseTenantsForLease). */
  @Get([LEASE_TENANTS_ROUTES.admin, LEASE_TENANTS_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listLeaseTenantsForLease(req as never, res as never);
  }

  /** PUT /lease-tenants/:leaseTenantId (updateLeaseTenant). */
  @Input({ body: leaseTenantUpdateSchema })
  @Put([LEASE_TENANT_BY_ID_ROUTES.admin, LEASE_TENANT_BY_ID_ROUTES.manager])
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateLeaseTenant(req as never, res as never);
  }

  /** DELETE /lease-tenants/:leaseTenantId (deleteLeaseTenant). */
  @Delete([LEASE_TENANT_BY_ID_ROUTES.admin, LEASE_TENANT_BY_ID_ROUTES.manager])
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteLeaseTenant(req as never, res as never);
  }

  /** POST /leases/:leaseId/lease-tenants (addLeaseTenant). */
  @Input({ body: leaseTenantCreateSchema })
  @Post([LEASE_TENANTS_ROUTES.admin, LEASE_TENANTS_ROUTES.manager])
  add(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.addLeaseTenant(req as never, res as never);
  }
}
