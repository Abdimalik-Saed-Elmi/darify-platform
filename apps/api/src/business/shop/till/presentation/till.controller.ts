import { Controller, Delete, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { TILL_HANDLERS, type TillHandlers } from "../application/till";
import {
  POS_CATALOG_ROUTES,
  POS_LEDGERS_ROUTES,
  POS_LEDGER_BY_TENANT_ROUTES,
  POS_LEDGER_PAYMENTS_ROUTES,
  POS_SALES_ROUTES,
  POS_SALE_BY_ID_ROUTES,
  POS_SALE_VOID_ROUTES,
  POS_TENANT_UNITS_ROUTES,
} from "./till.routes";

/**
 * THE TILL AND THE SHOP ACCOUNTS ON NESTJS (ADR-060): every route of Pos.Routes.ts, which is deleted, on both mounts. The
 * order below is the router's own.
 */
@Controller()
export class TillController {
  constructor(@Inject(TILL_HANDLERS) private readonly handlers: TillHandlers) {}

  /** GET /pos/catalog (getPosCatalog). */
  @Get([POS_CATALOG_ROUTES.admin, POS_CATALOG_ROUTES.manager])
  catalog(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPosCatalog(req as never, res as never);
  }

  /** GET /pos/tenant-units/:tenantId (getTenantUnitsForPos). */
  @Get([POS_TENANT_UNITS_ROUTES.admin, POS_TENANT_UNITS_ROUTES.manager])
  tenantUnits(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTenantUnitsForPos(req as never, res as never);
  }

  /** GET /pos/sales (listPosSales). */
  @Get([POS_SALES_ROUTES.admin, POS_SALES_ROUTES.manager])
  listSales(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPosSales(req as never, res as never);
  }

  /** POST /pos/sales (createPosSale). */
  @Post([POS_SALES_ROUTES.admin, POS_SALES_ROUTES.manager])
  sell(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createPosSale(req as never, res as never);
  }

  /** GET /pos/sales/:saleId (getPosSaleById). */
  @Get([POS_SALE_BY_ID_ROUTES.admin, POS_SALE_BY_ID_ROUTES.manager])
  saleById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPosSaleById(req as never, res as never);
  }

  /** POST /pos/sales/:saleId/void (voidPosSale). */
  @Post([POS_SALE_VOID_ROUTES.admin, POS_SALE_VOID_ROUTES.manager])
  voidSale(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.voidPosSale(req as never, res as never);
  }

  /** DELETE /pos/sales/:saleId (removePosSale). */
  @Delete([POS_SALE_BY_ID_ROUTES.admin, POS_SALE_BY_ID_ROUTES.manager])
  removeSale(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.removePosSale(req as never, res as never);
  }

  /** GET /pos/ledger (listPosLedgers). */
  @Get([POS_LEDGERS_ROUTES.admin, POS_LEDGERS_ROUTES.manager])
  listLedgers(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listPosLedgers(req as never, res as never);
  }

  /** GET /pos/ledger/:tenantId (getPosTenantLedger). */
  @Get([POS_LEDGER_BY_TENANT_ROUTES.admin, POS_LEDGER_BY_TENANT_ROUTES.manager])
  ledgerOfTenant(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPosTenantLedger(req as never, res as never);
  }

  /** POST /pos/ledger/:tenantId/payments (recordPosTenantPayment). */
  @Post([POS_LEDGER_PAYMENTS_ROUTES.admin, POS_LEDGER_PAYMENTS_ROUTES.manager])
  recordPayment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordPosTenantPayment(req as never, res as never);
  }
}
