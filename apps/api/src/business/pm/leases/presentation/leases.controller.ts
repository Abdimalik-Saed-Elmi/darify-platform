import { Controller, Delete, Get, Inject, Patch, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { leaseChangeUnitSchema, leaseCreateSchema, leaseListQuerySchema, leaseSwapUnitsSchema, leaseTerminateSchema, leaseUpdateSchema } from "@/validation/admin/lease/LeaseValidation";
import { LEASE_HANDLERS, type LeaseHandlers } from "../application/leases";
import {
  LEASE_ARCHIVE_ROUTES,
  LEASE_BY_ID_ROUTES,
  LEASE_DOCUMENTS_ROUTES,
  LEASE_TERMINATE_ROUTES,
  LEASE_UNARCHIVE_ROUTES,
  LEASE_UNIT_ROUTES,
  LEASES_ROUTES,
  LEASES_SWAP_UNITS_ROUTES,
  TENANT_LEASES_ROUTES,
  UNIT_LEASES_ROUTES,
} from "./leases.routes";

/**
 * PM'S LEASES ON NESTJS (ADR-060): the Leases of a Unit and of a Tenant, /leases itself and a Lease's documents, on both mounts. Each route answers through the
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

  /** POST /leases/swap-units (swapLeaseUnitsHandler): two Leases change Units with each other. */
  @Input({ body: leaseSwapUnitsSchema })
  @Post([LEASES_SWAP_UNITS_ROUTES.admin, LEASES_SWAP_UNITS_ROUTES.manager])
  swapUnits(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.swapLeaseUnitsHandler(req as never, res as never);
  }

  /** PUT /leases/:leaseId/unit (changeLeaseUnitHandler). */
  @Input({ body: leaseChangeUnitSchema })
  @Put([LEASE_UNIT_ROUTES.admin, LEASE_UNIT_ROUTES.manager])
  changeUnit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.changeLeaseUnitHandler(req as never, res as never);
  }

  /** POST /leases/:leaseId/terminate (processLeaseTermination): the end of the Lease and its deposit. */
  @Input({ body: leaseTerminateSchema })
  @Post([LEASE_TERMINATE_ROUTES.admin, LEASE_TERMINATE_ROUTES.manager])
  terminate(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.processLeaseTermination(req as never, res as never);
  }

  /** PATCH /leases/:leaseId/archive (archiveLease). */
  @Patch([LEASE_ARCHIVE_ROUTES.admin, LEASE_ARCHIVE_ROUTES.manager])
  archive(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.archiveLease(req as never, res as never);
  }

  /** PATCH /leases/:leaseId/unarchive (unarchiveLease). */
  @Patch([LEASE_UNARCHIVE_ROUTES.admin, LEASE_UNARCHIVE_ROUTES.manager])
  unarchive(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.unarchiveLease(req as never, res as never);
  }

  /** PUT /leases/:leaseId (updateLease). */
  @Input({ body: leaseUpdateSchema })
  @Put([LEASE_BY_ID_ROUTES.admin, LEASE_BY_ID_ROUTES.manager])
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateLease(req as never, res as never);
  }

  /** DELETE /leases/:leaseId (deleteLease). */
  @Delete([LEASE_BY_ID_ROUTES.admin, LEASE_BY_ID_ROUTES.manager])
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteLease(req as never, res as never);
  }

  /** POST /leases/:leaseId/documents (uploadLeaseDocument). The multer and the content check are the binder's. */
  @Post([LEASE_DOCUMENTS_ROUTES.admin, LEASE_DOCUMENTS_ROUTES.manager])
  uploadDocument(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.uploadLeaseDocument(req as never, res as never);
  }
}
