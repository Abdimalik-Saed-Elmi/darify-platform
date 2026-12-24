/**
 * UTILITY CHARGES ON NESTJS: the port the controller is given.
 *
 * The handlers are UtilityChargeController.ts's, MOVED UNCHANGED to ../infrastructure/utility-charge-handlers.ts: each reads
 * the request and writes the response itself, exactly as it did behind the Express router, so every check runs in the same
 * order with the same answers. The controller is given them by token and never imports infrastructure (ADR-057's layer
 * rule); the guard chains in front of each route are the composition root's (src/routes/nest/binders/utility-charges.ts).
 *
 * The request and response are the Express objects Nest hands the controller (`@Req()`, `@Res()`); this layer names no
 * package, so their types are opaque here.
 */
export const UTILITY_CHARGE_HANDLERS = Symbol("UTILITY_CHARGE_HANDLERS");

export type UtilityChargeHandler = (req: never, res: never) => Promise<unknown>;

export interface UtilityChargeHandlers {
  listUtilityChargeUnits: UtilityChargeHandler;
  getMeterReport: UtilityChargeHandler;
  listUtilityCharges: UtilityChargeHandler;
  createUtilityChargesBulk: UtilityChargeHandler;
  invoicePendingCharges: UtilityChargeHandler;
  createUtilityCharge: UtilityChargeHandler;
  deleteUtilityCharge: UtilityChargeHandler;
}
