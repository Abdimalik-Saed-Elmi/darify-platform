import type { Handler } from "./handler";

/** Plan 02 M05: a Unit's change of Owner (set-up S01-S03). */
export async function ownershipHandlers() {
  const ctl = await import("../../../src/controller/admin/unit/OwnershipController");
  return {
    createOwnershipForUnit: ctl.createOwnershipForUnit as Handler,
  };
}

/** Plan 02 M05: a Unit's fee settings (set-up S04, the unit screens). */
export async function unitFeeSettingsHandlers() {
  const ctl = await import("../../../src/controller/admin/owner/UnitFeeSettingsController");
  return {
    upsertUnitFeeSettings: ctl.upsertUnitFeeSettings as Handler,
    getUnitFeeSettings: ctl.getUnitFeeSettings as Handler,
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

/**
 * #207 (P3 M05): appended step O1/H1 - an Ownership changed and deleted, a Unit assigned, Units bulk-assigned, an owner
 * login bootstrapped onto a Unit, and the handover of a let Unit. Composed in ../ownership-writes.ts.
 */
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
