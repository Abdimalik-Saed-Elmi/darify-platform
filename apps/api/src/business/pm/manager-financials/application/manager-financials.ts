/**
 * THE MANAGER'S FINANCIALS ON NESTJS: the port the controller is given.
 *
 * The handler is ManagerFinancialsController.ts's getManagerFinancialsOverview, which stays where it is. It reads the
 * request and writes the response itself, exactly as it did behind the Express router. The guard chain is the composition
 * root's (src/routes/nest/binders/manager-financials.ts).
 *
 * The request and response are the Express objects Nest hands the controller (`@Req()`, `@Res()`); this layer names no
 * package, so their types are opaque here.
 */
export const MANAGER_FINANCIALS_HANDLERS = Symbol("MANAGER_FINANCIALS_HANDLERS");

export interface ManagerFinancialsHandlers {
  getManagerFinancialsOverview: (req: never, res: never) => Promise<unknown>;
}
