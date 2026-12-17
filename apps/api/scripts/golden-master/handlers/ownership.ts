import type { Handler } from "./handler";

/**
 * Plan 02 M05: a Unit's change of Owner (set-up S01-S03). #207: POST /units/:unitId/ownerships is NestJS's; the set-up
 * opens its Ownerships through the NestJS OwnershipWritesController - see ../ownership-writes.ts.
 */
export async function ownershipHandlers() {
  const m = await import("../ownership-writes");
  return {
    createOwnershipForUnit: m.createOwnership as Handler,
  };
}

/** Plan 02 M05: a Unit's fee settings (set-up S04, the unit screens). #207: the write is NestJS's, the read Express's. */
export async function unitFeeSettingsHandlers() {
  const m = await import("../ownership-writes");
  return {
    upsertUnitFeeSettings: m.upsertUnitFeeSettings as Handler,
    getUnitFeeSettings: m.getUnitFeeSettings as Handler,
  };
}

/** Plan 02 M05: the unit assignment screens. */
export async function unitAssignmentHandlers() {
  const ctl = await import("../../../src/controller/admin/owner/UnitAssignmentController");
  return {
    getUnitAssignment: ctl.getUnitAssignment as Handler,
    listUnitAssignments: ctl.listUnitAssignments as Handler,
  };
}

/** #207 (P3 M05): the appended step O1/H1's writes, through the NestJS controllers (../ownership-writes.ts). */
export async function ownershipWriteHandlers() {
  const m = await import("../ownership-writes");
  return {
    createOwnership: m.createOwnership as Handler,
    updateOwnership: m.updateOwnership as Handler,
    deleteOwnership: m.deleteOwnership as Handler,
    upsertUnitAssignment: m.upsertUnitAssignment as Handler,
    bulkAssignUnitsToOwner: m.bulkAssignUnitsToOwner as Handler,
    bootstrapOwnerForUnit: m.bootstrapOwnerForUnit as Handler,
    unitHandover: m.unitHandover as Handler,
  };
}
