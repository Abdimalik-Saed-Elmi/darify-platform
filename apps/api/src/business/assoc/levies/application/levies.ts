/**
 * THE BUDGETS, LEVY RUNS, LEVY PAYMENTS AND ARREARS OF AN ASSOCIATION ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express routers called, UNCHANGED and where they were (src/controller/admin/assoc and ../../levy-payment.controller.ts). Each reads the request
 * and writes the response itself, so every check runs in the same order with the same answers. The controller is given them
 * by token and never imports infrastructure (ADR-057's layer rule); the guard chain is the composition root's
 * (src/routes/nest/binders/associations.ts).
 */
export const LEVIES_HANDLERS = Symbol("LEVIES_HANDLERS");

type Handler = (req: never, res: never) => Promise<unknown>;

export interface LeviesHandlers {
  postBudget: Handler;
  getBudgets: Handler;
  postBudgetCancellation: Handler;
  postLevyRun: Handler;
  getLevies: Handler;
  postLevyExclusion: Handler;
  getLevyExclusions: Handler;
  getLevyNoticeHandler: Handler;
  listAssociationLevyPayments: Handler;
  createLevyPayment: Handler;
  correctLevyPayment: Handler;
  getLevyPaymentReceipt: Handler;
  getAssociationArrears: Handler;
  sendAssociationArrearsReminders: Handler;
}
