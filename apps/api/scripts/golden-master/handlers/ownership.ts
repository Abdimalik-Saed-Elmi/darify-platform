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
