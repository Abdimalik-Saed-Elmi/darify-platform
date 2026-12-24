import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { leaseCreateSchema, leaseListQuerySchema } from "@/validation/admin/lease/LeaseValidation";
import { LEASE_HANDLERS, type LeaseHandlers } from "../application/leases";
import { LEASE_BY_ID_ROUTES, LEASE_DOCUMENTS_ROUTES, LEASES_ROUTES, TENANT_LEASES_ROUTES, UNIT_LEASES_ROUTES } from "./leases.routes";

/**
 * PM'S LEASES ON NESTJS (ADR-060): the Leases of a Unit and of a Tenant, the reads of /leases and a Lease's documents, on both mounts. Each route answers through the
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

  /** GET /leases (listLeases). A manager's list holds the Leases of his Buildings. */
  @Input({ query: leaseListQuerySchema })
  @Get([LEASES_ROUTES.admin, LEASES_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listLeases(req as never, res as never);
  }

  /** GET /leases/:leaseId (getLease): the Lease, what is owed on it, its last payments and its documents. */
  @Get([LEASE_BY_ID_ROUTES.admin, LEASE_BY_ID_ROUTES.manager])
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getLease(req as never, res as never);
  }

  /** GET /leases/:leaseId/documents (listLeaseDocuments). */
  @Get([LEASE_DOCUMENTS_ROUTES.admin, LEASE_DOCUMENTS_ROUTES.manager])
  documents(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listLeaseDocuments(req as never, res as never);
  }
}
