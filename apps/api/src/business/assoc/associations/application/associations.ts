/**
 * ASSOCIATIONS, THEIR UNITS AND QUOTAS, THEIR BUILDINGS, STATEMENTS AND RECONCILIATIONS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express routers called, UNCHANGED and where they were (src/controller/admin/association). Each reads the request
 * and writes the response itself, so every check runs in the same order with the same answers. The controller is given them
 * by token and never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/associations.ts).
 */
export const ASSOCIATIONS_HANDLERS = Symbol("ASSOCIATIONS_HANDLERS");

type Handler = (req: never, res: never) => Promise<unknown>;

export interface AssociationsHandlers {
  getAssociationOwnerStatement: Handler;
  getAssociationStatementHandler: Handler;
  listAssociationReconciliations: Handler;
  runAssociationReconciliation: Handler;
  listUnresolvedReconciliations: Handler;
  resolveReconciliation: Handler;
  listAssociationsHandler: Handler;
  createAssociationHandler: Handler;
  quotaPreviewHandler: Handler;
  attachBuildingHandler: Handler;
  endBuildingAttachmentHandler: Handler;
  listAssociationBuildingAttachmentsHandler: Handler;
  getAssociationHandler: Handler;
  updateAssociationHandler: Handler;
  changeMembershipHandler: Handler;
  periodOwnersHandler: Handler;
}
