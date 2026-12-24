import { Controller, Get, Inject, Patch, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import {
  buildingAttachmentUpdateSchema,
  buildingAttachSchema,
  listingCreateSchema,
  listingListQuerySchema,
  listingStateSchema,
  listingUpdateSchema,
} from "@/business/sales/sales.validation";
import { LISTINGS_HANDLERS, type ListingsHandlers } from "../application/listings";
import * as R from "./listings.routes";

/** LISTINGS, AND A BUILDING PUT INTO SALES (ADR-060): the routes Sales.Routes.ts served, in its order. */
@Controller()
export class ListingsController {
  constructor(@Inject(LISTINGS_HANDLERS) private readonly handlers: ListingsHandlers) {}

  /** POST /admin/sales/buildings/:buildingId/attachment. */
  @Input({ body: buildingAttachSchema })
  @Post(R.SALES_BUILDING_ATTACHMENT_ROUTE)
  attachBuilding(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.attachBuilding(req as never, res as never);
  }

  /** PATCH /admin/sales/buildings/:buildingId/attachment. */
  @Input({ body: buildingAttachmentUpdateSchema })
  @Patch(R.SALES_BUILDING_ATTACHMENT_ROUTE)
  updateBuildingAttachment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateBuildingAttachment(req as never, res as never);
  }

  /** GET /admin/sales/listings. */
  @Input({ query: listingListQuerySchema })
  @Get(R.SALES_LISTINGS_ROUTE)
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.list(req as never, res as never);
  }

  /** POST /admin/sales/listings. */
  @Input({ body: listingCreateSchema })
  @Post(R.SALES_LISTINGS_ROUTE)
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.create(req as never, res as never);
  }

  /** GET /admin/sales/listings/:listingId. */
  @Get(R.SALES_LISTING_ROUTE)
  getOne(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOne(req as never, res as never);
  }

  /** PATCH /admin/sales/listings/:listingId. */
  @Input({ body: listingUpdateSchema })
  @Patch(R.SALES_LISTING_ROUTE)
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.update(req as never, res as never);
  }

  /** POST /admin/sales/listings/:listingId/state. */
  @Input({ body: listingStateSchema })
  @Post(R.SALES_LISTING_STATE_ROUTE)
  changeState(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.changeState(req as never, res as never);
  }
}
