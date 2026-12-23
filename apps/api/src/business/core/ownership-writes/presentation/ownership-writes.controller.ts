import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { OWNERSHIP_WRITE_HANDLERS, type OwnershipWriteHandlers } from "../application/ownership-writes";
import { OWNERSHIP_BY_ID_ROUTES, UNIT_HANDOVER_ROUTE, UNIT_HISTORY_ROUTE, UNIT_OWNERSHIPS_ROUTES } from "./ownership-writes.routes";

/**
 * CORE'S OWNERSHIP WRITES AND THE UNIT HANDOVER ON NESTJS (issue #207, P3 M05): the seven write registrations of
 * OwnershipUnderUnit.Routes.ts (POST), OwnershipById.Routes.ts (PUT, DELETE) on both mounts and UnitHandover.Routes.ts
 * (POST, admin). Each route answers through the handler its Express router called (../application/ownership-writes.ts
 * says why they are the same functions); the order of the routes below is the routers' own. ADR-060 added the two reads.
 */
@Controller()
export class OwnershipWritesController {
  constructor(@Inject(OWNERSHIP_WRITE_HANDLERS) private readonly handlers: OwnershipWriteHandlers) {}

  /** POST /units/:unitId/ownerships (createOwnershipForUnit). */
  @Post([UNIT_OWNERSHIPS_ROUTES.admin, UNIT_OWNERSHIPS_ROUTES.manager])
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createOwnershipForUnit(req as never, res as never);
  }

  /** PUT /ownerships/:ownershipId (updateOwnership). */
  @Put([OWNERSHIP_BY_ID_ROUTES.admin, OWNERSHIP_BY_ID_ROUTES.manager])
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateOwnership(req as never, res as never);
  }

  /** DELETE /ownerships/:ownershipId (deleteOwnership). */
  @Delete([OWNERSHIP_BY_ID_ROUTES.admin, OWNERSHIP_BY_ID_ROUTES.manager])
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteOwnership(req as never, res as never);
  }

  /** POST /units/:unitId/handover (makeUnitHandoverHandler over the composition root's ports), after the Module switch. */
  @Post(UNIT_HANDOVER_ROUTE)
  handover(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.unitHandover(req as never, res as never);
  }

  /** GET /units/:unitId/ownerships (listOwnershipsForUnit). */
  @Get([UNIT_OWNERSHIPS_ROUTES.admin, UNIT_OWNERSHIPS_ROUTES.manager])
  listOfUnit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listOwnershipsForUnit(req as never, res as never);
  }

  /** GET /units/:unitId/history (getUnitHistory): the Unit's whole history across the three lines, in one read. */
  @Get(UNIT_HISTORY_ROUTE)
  history(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUnitHistory(req as never, res as never);
  }
}
