import { Controller, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { unitAssignmentListQuerySchema } from "@/validation/admin/owner/OwnerFinanceValidation";
import { UNIT_OWNER_WRITE_HANDLERS, type UnitOwnerWriteHandlers } from "../application/unit-owner-writes";
import { OWNER_BULK_OWNERSHIPS_ROUTES, UNIT_ASSIGNMENT_ROUTES, UNIT_ASSIGNMENTS_ROUTES, UNIT_FEE_SETTINGS_ROUTES, UNIT_OWNER_BOOTSTRAP_ROUTES } from "./unit-owner-writes.routes";

/**
 * PM'S UNIT OWNER WRITES ON NESTJS (issue #207, P3 M05): the eight write registrations of UnitOwnerExtras.Routes.ts
 * (PUT assignment, PUT fee-settings), OwnerBootstrap.Routes.ts (POST) and Owner.Routes.ts (POST ownerships/bulk), each on
 * both mounts. Each route answers through the handler its Express router called (../application/unit-owner-writes.ts
 * says why they are the same functions). ADR-060 added the three reads.
 */
@Controller()
export class UnitOwnerWritesController {
  constructor(@Inject(UNIT_OWNER_WRITE_HANDLERS) private readonly handlers: UnitOwnerWriteHandlers) {}

  /** PUT /units/:unitId/assignment (upsertUnitAssignment): assign, reassign or clear the Unit's Owner. */
  @Put([UNIT_ASSIGNMENT_ROUTES.admin, UNIT_ASSIGNMENT_ROUTES.manager])
  assign(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.upsertUnitAssignment(req as never, res as never);
  }

  /** PUT /units/:unitId/fee-settings (upsertUnitFeeSettings): the fee terms of the Unit's open Mandate. */
  @Put([UNIT_FEE_SETTINGS_ROUTES.admin, UNIT_FEE_SETTINGS_ROUTES.manager])
  feeSettings(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.upsertUnitFeeSettings(req as never, res as never);
  }

  /** POST /units/:unitId/owners/bootstrap (bootstrapOwnerForUnit): a new owner login and its Ownership of the Unit. */
  @Post([UNIT_OWNER_BOOTSTRAP_ROUTES.admin, UNIT_OWNER_BOOTSTRAP_ROUTES.manager])
  bootstrap(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.bootstrapOwnerForUnit(req as never, res as never);
  }

  /** POST /owners/:ownerId/ownerships/bulk (bulkAssignUnitsToOwner): many Units to one Owner, in one transaction. */
  @Post([OWNER_BULK_OWNERSHIPS_ROUTES.admin, OWNER_BULK_OWNERSHIPS_ROUTES.manager])
  bulk(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.bulkAssignUnitsToOwner(req as never, res as never);
  }

  /** GET /units/:unitId/assignment (getUnitAssignment). */
  @Get([UNIT_ASSIGNMENT_ROUTES.admin, UNIT_ASSIGNMENT_ROUTES.manager])
  assignment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUnitAssignment(req as never, res as never);
  }

  /** GET /units/:unitId/fee-settings (getUnitFeeSettings). */
  @Get([UNIT_FEE_SETTINGS_ROUTES.admin, UNIT_FEE_SETTINGS_ROUTES.manager])
  readFeeSettings(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUnitFeeSettings(req as never, res as never);
  }

  /** GET /unit-assignments (listUnitAssignments): Units with their Owner, or those nobody owns. */
  @Input({ query: unitAssignmentListQuerySchema })
  @Get([UNIT_ASSIGNMENTS_ROUTES.admin, UNIT_ASSIGNMENTS_ROUTES.manager])
  listAssignments(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listUnitAssignments(req as never, res as never);
  }
}
