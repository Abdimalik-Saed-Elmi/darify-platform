/**
 * THE OWNERS WITH THEIR BALANCES ON NESTJS: the port the controller is given.
 *
 * The handler is OwnerFinanceController.ts's listOwnerPayments, which stays where it is beside the handlers of
 * /owners/:ownerId/ledger, /top-up and /payout. It reads the request and writes the response itself, exactly as it did
 * behind the Express router. The guard chains are the composition root's (src/routes/nest/binders/owner-payments.ts).
 *
 * The request and response are the Express objects Nest hands the controller (`@Req()`, `@Res()`); this layer names no
 * package, so their types are opaque here.
 */
export const OWNER_PAYMENT_HANDLERS = Symbol("OWNER_PAYMENT_HANDLERS");

export interface OwnerPaymentHandlers {
  listOwnerPayments: (req: never, res: never) => Promise<unknown>;
}
