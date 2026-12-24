import { Module, type DynamicModule } from "@nestjs/common";
import {
  changeMembershipHandler,
  createAssociationHandler,
  getAssociationHandler,
  listAssociationsHandler,
  periodOwnersHandler,
  quotaPreviewHandler,
  updateAssociationHandler,
} from "@/controller/admin/association/AssociationController";
import {
  getAssociationOwnerStatement,
  getAssociationStatementHandler,
  listAssociationReconciliations,
  listUnresolvedReconciliations,
  resolveReconciliation,
  runAssociationReconciliation,
} from "@/controller/admin/association/AssociationStatementController";
import { attachBuildingHandler, endBuildingAttachmentHandler, listAssociationBuildingAttachmentsHandler } from "@/controller/admin/association/BuildingAttachmentController";
import { ASSOCIATIONS_HANDLERS, type AssociationsHandlers } from "./application/associations";
import { AssociationsController } from "./presentation/associations.controller";

/** The handlers, bound to the port by token. */
export const associationsHandlers: AssociationsHandlers = {
  getAssociationOwnerStatement,
  getAssociationStatementHandler,
  listAssociationReconciliations,
  runAssociationReconciliation,
  listUnresolvedReconciliations,
  resolveReconciliation,
  listAssociationsHandler,
  createAssociationHandler,
  quotaPreviewHandler,
  attachBuildingHandler,
  endBuildingAttachmentHandler,
  listAssociationBuildingAttachmentsHandler,
  getAssociationHandler,
  updateAssociationHandler,
  changeMembershipHandler,
  periodOwnersHandler,
} as unknown as AssociationsHandlers;

/** ASSOCIATIONS, THEIR UNITS AND QUOTAS, THEIR BUILDINGS, STATEMENTS AND RECONCILIATIONS (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class AssociationsModule {
  static register(): DynamicModule {
    return {
      module: AssociationsModule,
      controllers: [AssociationsController],
      providers: [{ provide: ASSOCIATIONS_HANDLERS, useValue: associationsHandlers }],
    };
  }
}
