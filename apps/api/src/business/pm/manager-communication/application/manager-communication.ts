/**
 * THE MANAGER'S COMMUNICATION SNAPSHOT ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handler is the function the Express router called, UNCHANGED and where it was (src/controller/manager/ManagerController.ts). It reads
 * the request and writes the response itself. The controller is given it by token and never imports infrastructure (ADR-057's
 * layer rule); the guard chain is the composition root's (src/routes/nest/binders/messaging.ts).
 */
export const MANAGER_COMMUNICATION_HANDLER = Symbol("MANAGER_COMMUNICATION_HANDLER");

export type ManagerCommunicationHandler = (req: never, res: never) => Promise<unknown>;
