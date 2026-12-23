import type { Request, Response } from "express";
import { ownershipWriteHandlers } from "../../src/business/core/ownership-writes/ownership-writes.module";
import { OwnershipWritesController } from "../../src/business/core/ownership-writes/presentation/ownership-writes.controller";
import { unitOwnerWriteHandlers } from "../../src/business/pm/unit-owner-writes/unit-owner-writes.module";
import { UnitOwnerWritesController } from "../../src/business/pm/unit-owner-writes/presentation/unit-owner-writes.controller";
import { UNIT_HANDOVER_PORTS } from "../../src/routes/admin/unit/UnitHandover.Routes";

/**
 * #207 (P3 M05): THE GOLDEN MASTER'S OWNERSHIP WRITES, ON THE NESTJS ROUTES. The Express registrations are deleted in the
 * same PR, so the set-up's change of Owner (S01-S03) and fee settings (S04), and the appended step O1/H1, are answered by
 * the NestJS controllers (src/business/core/ownership-writes, src/business/pm/unit-owner-writes), built here with exactly
 * the handlers their modules bind - the handover's Module ports the composition root's (UNIT_HANDOVER_PORTS) - and
 * called as the golden master calls every handler. It runs on whichever Prisma client is active.
 */
const ownership = new OwnershipWritesController(ownershipWriteHandlers(UNIT_HANDOVER_PORTS));
const unitOwner = new UnitOwnerWritesController(unitOwnerWriteHandlers);

export const createOwnership = (req: Request, res: Response) => ownership.create(req as never, res as never);
export const updateOwnership = (req: Request, res: Response) => ownership.update(req as never, res as never);
export const deleteOwnership = (req: Request, res: Response) => ownership.remove(req as never, res as never);
export const unitHandover = (req: Request, res: Response) => ownership.handover(req as never, res as never);
export const upsertUnitAssignment = (req: Request, res: Response) => unitOwner.assign(req as never, res as never);
export const upsertUnitFeeSettings = (req: Request, res: Response) => unitOwner.feeSettings(req as never, res as never);
export const bootstrapOwnerForUnit = (req: Request, res: Response) => unitOwner.bootstrap(req as never, res as never);
export const bulkAssignUnitsToOwner = (req: Request, res: Response) => unitOwner.bulk(req as never, res as never);
/** The fee-settings READ stays Express's (only the write moved); re-exported so the area file keeps one import per loader. */
export { getUnitFeeSettings } from "../../src/controller/admin/owner/UnitFeeSettingsController";
