import { Module, type DynamicModule } from "@nestjs/common";
import { bulkAssignUnitsToOwner, getUnitAssignment, listUnitAssignments, upsertUnitAssignment } from "@/controller/admin/owner/UnitAssignmentController";
import { getUnitFeeSettings, upsertUnitFeeSettings } from "@/controller/admin/owner/UnitFeeSettingsController";
import { bootstrapOwnerForUnit } from "@/controller/admin/owner/OwnerController";
import { UNIT_OWNER_WRITE_HANDLERS, type UnitOwnerWriteHandlers } from "./application/unit-owner-writes";
import { UnitOwnerWritesController } from "./presentation/unit-owner-writes.controller";

/** The handlers, bound to the port by token (the golden master composes the controller from the same object). */
export const unitOwnerWriteHandlers: UnitOwnerWriteHandlers = {
  upsertUnitAssignment,
  upsertUnitFeeSettings,
  bootstrapOwnerForUnit,
  bulkAssignUnitsToOwner,
  getUnitAssignment,
  getUnitFeeSettings,
  listUnitAssignments,
} as unknown as UnitOwnerWriteHandlers;

/**
 * PM'S UNIT OWNER WRITES MODULE (issue #207, P3 M05): PUT /units/:unitId/assignment and /units/:unitId/fee-settings,
 * POST /units/:unitId/owners/bootstrap and /owners/:ownerId/ownerships/bulk, and (ADR-060) the reads GET
 * /units/:unitId/assignment, /units/:unitId/fee-settings and /unit-assignments, on both mounts. The module registers the
 * routes and nothing in front of them: the guard chains (each mount's, and the admin mount's two pm write gates) are
 * the composition root's, exactly as the Express router files - not the controllers - owned them.
 */
@Module({})
export class UnitOwnerWritesModule {
  static register(): DynamicModule {
    return {
      module: UnitOwnerWritesModule,
      controllers: [UnitOwnerWritesController],
      providers: [{ provide: UNIT_OWNER_WRITE_HANDLERS, useValue: unitOwnerWriteHandlers }],
    };
  }
}
