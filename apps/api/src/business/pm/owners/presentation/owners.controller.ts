import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { ownerLedgerQuerySchema, ownerPayoutSchema, ownerProfileUnitsQuerySchema, ownerTopUpSchema, ownerUnitServiceChargeSchema } from "@/validation/admin/owner/OwnerFinanceValidation";
import { ownerCreateSchema, ownerListQuerySchema, ownerUpdateSchema } from "@/validation/admin/owner/OwnerValidation";
import { OWNER_HANDLERS, type OwnerHandlers } from "../application/owners";
import {
  OWNER_BY_ID_ROUTES,
  OWNER_DEPOSIT_ROUTES,
  OWNER_LEDGER_ROUTES,
  OWNER_PAYOUT_ROUTES,
  OWNER_SUMMARY_ROUTES,
  OWNER_TOP_UP_ROUTES,
  OWNER_UNIT_SERVICE_CHARGE_ROUTES,
  OWNER_UNITS_ROUTES,
  OWNER_WITHDRAW_ROUTES,
  OWNERS_ROUTES,
} from "./owners.routes";

/**
 * PM'S OWNERS ON NESTJS (ADR-060): the thirteen routes Owner.Routes.ts still had, on both mounts, each through the handler
 * that router called (../application/owners.ts), in the router's own order.
 */
@Controller()
export class OwnersController {
  constructor(@Inject(OWNER_HANDLERS) private readonly handlers: OwnerHandlers) {}

  /** GET /owners (listOwners). A manager's list holds the Owners he reaches. */
  @Input({ query: ownerListQuerySchema })
  @Get([OWNERS_ROUTES.admin, OWNERS_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listOwners(req as never, res as never);
  }

  /** POST /owners (createOwner): the Owner's login and its Person. */
  @Input({ body: ownerCreateSchema })
  @Post([OWNERS_ROUTES.admin, OWNERS_ROUTES.manager])
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createOwner(req as never, res as never);
  }

  /** GET /owners/:ownerId/ledger (getOwnerLedger). It puts right the stored Occupancy of the Ownerships it shows. */
  @Input({ query: ownerLedgerQuerySchema })
  @Get([OWNER_LEDGER_ROUTES.admin, OWNER_LEDGER_ROUTES.manager])
  ledger(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOwnerLedger(req as never, res as never);
  }

  /** GET /owners/:ownerId/summary (getOwnerSummary). */
  @Get([OWNER_SUMMARY_ROUTES.admin, OWNER_SUMMARY_ROUTES.manager])
  summary(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOwnerSummary(req as never, res as never);
  }

  /** GET /owners/:ownerId/units (listOwnerUnits). */
  @Input({ query: ownerProfileUnitsQuerySchema })
  @Get([OWNER_UNITS_ROUTES.admin, OWNER_UNITS_ROUTES.manager])
  units(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listOwnerUnits(req as never, res as never);
  }

  /** PUT /owners/:ownerId/units/:unitId/service-charge (setOwnerUnitServiceCharge). */
  @Input({ body: ownerUnitServiceChargeSchema })
  @Put([OWNER_UNIT_SERVICE_CHARGE_ROUTES.admin, OWNER_UNIT_SERVICE_CHARGE_ROUTES.manager])
  setServiceCharge(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.setOwnerUnitServiceCharge(req as never, res as never);
  }

  /** POST /owners/:ownerId/top-up (recordOwnerTopUp). The handler refuses a manager. */
  @Input({ body: ownerTopUpSchema })
  @Post([OWNER_TOP_UP_ROUTES.admin, OWNER_TOP_UP_ROUTES.manager])
  topUp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordOwnerTopUp(req as never, res as never);
  }

  /** POST /owners/:ownerId/payout (recordOwnerPayout). The handler refuses a manager. */
  @Input({ body: ownerPayoutSchema })
  @Post([OWNER_PAYOUT_ROUTES.admin, OWNER_PAYOUT_ROUTES.manager])
  payout(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordOwnerPayout(req as never, res as never);
  }

  /** POST /owners/:ownerId/deposit: the old name of /top-up. */
  @Input({ body: ownerTopUpSchema })
  @Post([OWNER_DEPOSIT_ROUTES.admin, OWNER_DEPOSIT_ROUTES.manager])
  deposit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordOwnerTopUp(req as never, res as never);
  }

  /** POST /owners/:ownerId/withdraw: the old name of /payout. */
  @Input({ body: ownerPayoutSchema })
  @Post([OWNER_WITHDRAW_ROUTES.admin, OWNER_WITHDRAW_ROUTES.manager])
  withdraw(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordOwnerPayout(req as never, res as never);
  }

  /** GET /owners/:ownerId (getOwnerById). */
  @Get([OWNER_BY_ID_ROUTES.admin, OWNER_BY_ID_ROUTES.manager])
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOwnerById(req as never, res as never);
  }

  /** PUT /owners/:ownerId (updateOwner). */
  @Input({ body: ownerUpdateSchema })
  @Put([OWNER_BY_ID_ROUTES.admin, OWNER_BY_ID_ROUTES.manager])
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateOwner(req as never, res as never);
  }

  /** DELETE /owners/:ownerId (deleteOwner). The handler refuses a manager. */
  @Delete([OWNER_BY_ID_ROUTES.admin, OWNER_BY_ID_ROUTES.manager])
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteOwner(req as never, res as never);
  }
}
