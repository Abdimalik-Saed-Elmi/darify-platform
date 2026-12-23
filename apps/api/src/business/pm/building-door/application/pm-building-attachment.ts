/**
 * A BUILDING'S PERIOD IN PROPERTY MANAGEMENT, ITS FOUR WRITES ON NESTJS (ADR-060): the port their controller is given.
 *
 * The four handlers are the functions PmBuildingAttachment.Routes.ts called, UNCHANGED and where they were
 * (src/business/pm/building-attachment.controller.ts). Each reads the request and writes the response itself, so every
 * check runs in the same order, with the same transaction and the audit row after it. The controller is given them by
 * token and never imports infrastructure (ADR-057's layer rule).
 */
export const PM_BUILDING_ATTACHMENT_HANDLERS = Symbol("PM_BUILDING_ATTACHMENT_HANDLERS");

export type PmBuildingAttachmentHandler = (req: never, res: never) => Promise<unknown>;

export interface PmBuildingAttachmentHandlers {
  attachPmBuildingHandler: PmBuildingAttachmentHandler;
  changePmBuildingUnitsHandler: PmBuildingAttachmentHandler;
  endPmBuildingHandler: PmBuildingAttachmentHandler;
  changePmBuildingStartHandler: PmBuildingAttachmentHandler;
}
