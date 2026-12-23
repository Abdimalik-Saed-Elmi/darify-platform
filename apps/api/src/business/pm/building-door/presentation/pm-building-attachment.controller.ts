import { Controller, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { pmBuildingAttachSchema, pmBuildingEndSchema, pmBuildingStartSchema, pmBuildingUnitsSchema } from "@/business/pm/building-attachment.validation";
import { PM_BUILDING_ATTACHMENT_HANDLERS, type PmBuildingAttachmentHandlers } from "../application/pm-building-attachment";
import { PM_BUILDING_ATTACH_ROUTE, PM_BUILDING_END_ROUTE, PM_BUILDING_START_ROUTE, PM_BUILDING_UNITS_ROUTE } from "./pm-building-door.routes";

/**
 * A BUILDING'S PERIOD IN PROPERTY MANAGEMENT, ITS FOUR WRITES ON NESTJS (ADR-060), admin mount only: what was left of
 * PmBuildingAttachment.Routes.ts. In front of each the composition root runs the admin mount's guards, then the pm write
 * gate. Nothing is deleted: a period ends by .../attachment/end.
 */
@Controller()
export class PmBuildingAttachmentController {
  constructor(@Inject(PM_BUILDING_ATTACHMENT_HANDLERS) private readonly handlers: PmBuildingAttachmentHandlers) {}

  /** POST /pm/buildings/:buildingId/attachment: the Building and the ticked Units come into Property Management. */
  @Input({ body: pmBuildingAttachSchema })
  @Post(PM_BUILDING_ATTACH_ROUTE)
  attach(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.attachPmBuildingHandler(req as never, res as never);
  }

  /** POST .../attachment/units: Units added to the open period, and taken out of it. */
  @Input({ body: pmBuildingUnitsSchema })
  @Post(PM_BUILDING_UNITS_ROUTE)
  units(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.changePmBuildingUnitsHandler(req as never, res as never);
  }

  /** POST .../attachment/end: the open period closes on a day. */
  @Input({ body: pmBuildingEndSchema })
  @Post(PM_BUILDING_END_ROUTE)
  end(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.endPmBuildingHandler(req as never, res as never);
  }

  /** POST .../attachment/start: puts right the start of the open period, as a recorded correction. */
  @Input({ body: pmBuildingStartSchema })
  @Post(PM_BUILDING_START_ROUTE)
  start(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.changePmBuildingStartHandler(req as never, res as never);
  }
}
