/**
 * PM'S UNIT OWNER WRITES ON NESTJS (issue #207, Phase 3 money slice M05): the port the controller is given.
 *
 * Plan phase-3/02 section 2: WRAP, DO NOT REWRITE. The four handlers below are the functions the Express routers
 * called, UNCHANGED and where they were: upsertUnitAssignment and bulkAssignUnitsToOwner
 * (src/controller/admin/owner/UnitAssignmentController.ts, which M06 shares),
 * upsertUnitFeeSettings (UnitFeeSettingsController.ts, beside getUnitFeeSettings) and bootstrapOwnerForUnit
 * (OwnerController.ts, M06's). Each reads the request and writes the response itself, so every check runs in the same
 * order, with the same bodies, the same transactions (the Ownership and its Mandate in one; the fee terms in the money
 * runner, withCashAndBankTransaction; the audit rows after them, outside - ruling 3 of batch 1 keeps that), the same
 * log lines and the same 500. No money arithmetic is retyped, and src/architecture/money-writers.ts is unchanged.
 *
 * ONE RULED DIFFERENCE (owner ruling 6, batch 2, 17 Dec): a percentage Service Fee above 100 is refused 400 by the
 * request schema (unitFeeSettingsUpsertSchema), where Express stored it on MongoDB and PostgreSQL's CHECK
 * unit_fee_settings_service_fee_value_agrees_with_service_fee_typ answered 500. scripts/owner-ruled-differences.json.
 *
 * ADR-060 added the three reads beside them, on the same terms: getUnitAssignment, getUnitFeeSettings and
 * listUnitAssignments.
 *
 * The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chains in
 * front of each route are the composition root's, as the router files owned them.
 */
export const UNIT_OWNER_WRITE_HANDLERS = Symbol("UNIT_OWNER_WRITE_HANDLERS");

export type UnitOwnerWriteHandler = (req: never, res: never) => Promise<unknown>;

export interface UnitOwnerWriteHandlers {
  upsertUnitAssignment: UnitOwnerWriteHandler;
  upsertUnitFeeSettings: UnitOwnerWriteHandler;
  bootstrapOwnerForUnit: UnitOwnerWriteHandler;
  bulkAssignUnitsToOwner: UnitOwnerWriteHandler;
  getUnitAssignment: UnitOwnerWriteHandler;
  getUnitFeeSettings: UnitOwnerWriteHandler;
  listUnitAssignments: UnitOwnerWriteHandler;
}
