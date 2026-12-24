/**
 * A COMPANY'S AUTOMATION JOBS ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express router called, UNCHANGED and where they were (src/controller/admin/automation/AutomationController.ts).
 * Each reads the request and writes the response itself, so every check runs in the same order, with the same transactions,
 * audit rows and answers. The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the
 * guard chain is the composition root's (src/routes/nest/binders/automation.ts).
 * The Company of a run is the signed-in user's, never the request's.
 */
export const AUTOMATION_HANDLERS = Symbol("AUTOMATION_HANDLERS");

export type AutomationHandler = (req: never, res: never) => Promise<unknown>;

export interface AutomationHandlers {
  listAutomationJobs: AutomationHandler;
  runAutomationJob: AutomationHandler;
}
