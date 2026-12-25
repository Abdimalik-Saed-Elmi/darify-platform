/**
 * SIGN-IN AND A LOGIN'S OWN PASSWORD ON NESTJS (ADR-060): the ports the two controllers are given.
 *
 * The handlers are the functions the Express routers called, UNCHANGED and where they were (src/controller/auth and
 * src/controller/settings). Each reads the request and writes the response itself, cookies and status included, so every check
 * runs in the same order, with the same rows and answers. The controllers are given them by token and never import
 * infrastructure (ADR-057's layer rule); the guards and the limits in front of them are the composition root's
 * (src/routes/nest/binders/sign-in.ts).
 */
export const SIGN_IN_HANDLERS = Symbol("SIGN_IN_HANDLERS");
export const OWN_PASSWORD_HANDLERS = Symbol("OWN_PASSWORD_HANDLERS");

export type SignInHandler = (req: never, res: never) => Promise<unknown>;

export interface SignInHandlers {
  getProfile: SignInHandler;
  checkAuth: SignInHandler;
  appStatus: SignInHandler;
  checkInvitation: SignInHandler;
  login: SignInHandler;
  verifyOTP: SignInHandler;
  logout: SignInHandler;
  refreshToken: SignInHandler;
  startApp: SignInHandler;
  confirmAppSetup: SignInHandler;
  switchAppOff: SignInHandler;
  acceptInvitationRequest: SignInHandler;
}

export interface OwnPasswordHandlers {
  resetPassword: SignInHandler;
  requestPasswordResetOtp: SignInHandler;
  confirmPasswordResetWithOtp: SignInHandler;
}
