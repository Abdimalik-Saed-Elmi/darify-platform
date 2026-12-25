import { Controller, Get, Inject, Patch, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import {
  asOfQuerySchema,
  associationCreateSchema,
  associationUpdateSchema,
  membershipChangeSchema,
  periodQuerySchema,
  quotaPreviewSchema,
} from "@/validation/admin/association/AssociationValidation";
import { attachAssocBuildingSchema, endAssocBuildingSchema } from "@/validation/admin/association/BuildingAttachmentValidation";
import { ASSOCIATIONS_HANDLERS, type AssociationsHandlers } from "../application/associations";
import * as R from "./associations.routes";

/** ASSOCIATIONS, THEIR UNITS AND QUOTAS, THEIR BUILDINGS, STATEMENTS AND RECONCILIATIONS (ADR-060). Every route AssociationStatement.Routes.ts and Association.Routes.ts served, in their order. */
@Controller()
export class AssociationsController {
  constructor(@Inject(ASSOCIATIONS_HANDLERS) private readonly handlers: AssociationsHandlers) {}

  /** GET /admin/associations/:associationId/owners/:personId/statement. */
  @Get(R.ASSOCIATION_OWNER_STATEMENT_ROUTE)
  getAssociationOwnerStatement(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAssociationOwnerStatement(req as never, res as never);
  }

  /** GET /admin/associations/:associationId/statement. */
  @Get(R.ASSOCIATION_STATEMENT_ROUTE)
  getAssociationStatementHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAssociationStatementHandler(req as never, res as never);
  }

  /** GET /admin/associations/:associationId/reconciliations. */
  @Get(R.ASSOCIATION_RECONCILIATIONS_ROUTE)
  listAssociationReconciliations(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listAssociationReconciliations(req as never, res as never);
  }

  /** POST /admin/associations/:associationId/reconciliations. */
  @Post(R.ASSOCIATION_RECONCILIATIONS_ROUTE)
  runAssociationReconciliation(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.runAssociationReconciliation(req as never, res as never);
  }

  /** GET /admin/associations/:associationId/reconciliations/unresolved. */
  @Get(R.ASSOCIATION_UNRESOLVED_RECONCILIATIONS_ROUTE)
  listUnresolvedReconciliations(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listUnresolvedReconciliations(req as never, res as never);
  }

  /** POST /admin/associations/:associationId/reconciliations/:reconciliationId/resolve. */
  @Post(R.ASSOCIATION_RECONCILIATION_RESOLVE_ROUTE)
  resolveReconciliation(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.resolveReconciliation(req as never, res as never);
  }

  /** GET /admin/associations. */
  @Input({ query: asOfQuerySchema })
  @Get(R.ASSOCIATIONS_ROUTE)
  listAssociationsHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listAssociationsHandler(req as never, res as never);
  }

  /** POST /admin/associations. */
  @Input({ body: associationCreateSchema })
  @Post(R.ASSOCIATIONS_ROUTE)
  createAssociationHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createAssociationHandler(req as never, res as never);
  }

  /** POST /admin/associations/quota-preview. */
  @Input({ body: quotaPreviewSchema })
  @Post(R.ASSOCIATION_QUOTA_PREVIEW_ROUTE)
  quotaPreviewHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.quotaPreviewHandler(req as never, res as never);
  }

  /** POST /admin/associations/buildings/:buildingId/attachment. */
  @Input({ body: attachAssocBuildingSchema })
  @Post(R.ASSOCIATION_BUILDING_ATTACH_ROUTE)
  attachBuildingHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.attachBuildingHandler(req as never, res as never);
  }

  /** POST /admin/associations/buildings/:buildingId/attachment/end. */
  @Input({ body: endAssocBuildingSchema })
  @Post(R.ASSOCIATION_BUILDING_END_ROUTE)
  endBuildingAttachmentHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.endBuildingAttachmentHandler(req as never, res as never);
  }

  /** GET /admin/associations/:associationId/building-attachments. */
  @Get(R.ASSOCIATION_BUILDING_PERIODS_ROUTE)
  listAssociationBuildingAttachmentsHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listAssociationBuildingAttachmentsHandler(req as never, res as never);
  }

  /** GET /admin/associations/:associationId. */
  @Input({ query: asOfQuerySchema })
  @Get(R.ASSOCIATION_ROUTE)
  getAssociationHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAssociationHandler(req as never, res as never);
  }

  /** PATCH /admin/associations/:associationId. */
  @Input({ body: associationUpdateSchema })
  @Patch(R.ASSOCIATION_ROUTE)
  updateAssociationHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateAssociationHandler(req as never, res as never);
  }

  /** POST /admin/associations/:associationId/membership. */
  @Input({ body: membershipChangeSchema })
  @Post(R.ASSOCIATION_MEMBERSHIP_ROUTE)
  changeMembershipHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.changeMembershipHandler(req as never, res as never);
  }

  /** GET /admin/associations/:associationId/period-owners. */
  @Input({ query: periodQuerySchema })
  @Get(R.ASSOCIATION_PERIOD_OWNERS_ROUTE)
  periodOwnersHandler(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.periodOwnersHandler(req as never, res as never);
  }
}
