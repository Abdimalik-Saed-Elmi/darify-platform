import type { Handler } from "./handler";

/** Plan 02 M06: the owner statement (stage 03). */
export async function ownerStatementHandlers() {
  const ctl = await import("../../../src/controller/admin/owner/OwnerFinanceController");
  return {
    getOwnerLedger: ctl.getOwnerLedger as Handler,
  };
}

/** Plan 02 M06: an Owner's units, summary and Management Charge override (set-up S05-S06, the owner screens). */
export async function ownerProfileHandlers() {
  const ctl = await import("../../../src/controller/admin/owner/OwnerProfileController");
  return {
    setOwnerUnitServiceCharge: ctl.setOwnerUnitServiceCharge as Handler,
    listOwnerUnits: ctl.listOwnerUnits as Handler,
    getOwnerSummary: ctl.getOwnerSummary as Handler,
  };
}

/** Plan 02 M06: the Owner profile screen. */
export async function ownerAdminHandlers() {
  const ctl = await import("../../../src/controller/admin/owner/OwnerController");
  return {
    getOwnerById: ctl.getOwnerById as Handler,
  };
}
