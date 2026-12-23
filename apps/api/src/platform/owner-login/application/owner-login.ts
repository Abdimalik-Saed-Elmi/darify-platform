/**
 * "GIVE THIS PERSON AN OWNER LOGIN" ON NESTJS (ADR-060): the port the controller is given. The handler is
 * giveOwnerLoginHandler, UNCHANGED and where it was (../owner-login.controller.ts): it reads the request and writes the
 * response itself. The controller is given it by token and never imports infrastructure (ADR-057's layer rule).
 */
export const OWNER_LOGIN_HANDLERS = Symbol("OWNER_LOGIN_HANDLERS");

export interface OwnerLoginHandlers {
  giveOwnerLoginHandler: (req: never, res: never) => Promise<unknown>;
}
