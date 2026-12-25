import { Module, type DynamicModule } from "@nestjs/common";
import { appStatus, confirmAppSetup, startApp, switchAppOff } from "@/controller/auth/AppController";
import { checkAuth, getProfile, login, logout, refreshToken, verifyOTP } from "@/controller/auth/AuthController";
import { acceptInvitationRequest, checkInvitation } from "@/controller/auth/InvitationController";
import { confirmPasswordResetWithOtp, requestPasswordResetOtp } from "@/controller/settings/PasswordResetOtp.Controller";
import { resetPassword } from "@/controller/settings/ResetPassword.Controller";
import { OWN_PASSWORD_HANDLERS, SIGN_IN_HANDLERS, type OwnPasswordHandlers, type SignInHandlers } from "./application/sign-in";
import { OwnPasswordController } from "./presentation/own-password.controller";
import { SignInController } from "./presentation/sign-in.controller";

/** The handlers, bound to the ports by token. */
export const signInHandlers: SignInHandlers = {
  getProfile,
  checkAuth,
  appStatus,
  checkInvitation,
  login,
  verifyOTP,
  logout,
  refreshToken,
  startApp,
  confirmAppSetup,
  switchAppOff,
  acceptInvitationRequest,
} as unknown as SignInHandlers;
export const ownPasswordHandlers: OwnPasswordHandlers = { resetPassword, requestPasswordResetOtp, confirmPasswordResetWithOtp } as unknown as OwnPasswordHandlers;

/** PLATFORM'S SIGN-IN MODULE. It registers the routes and nothing in front of them: the guards and the limits are the composition root's. */
@Module({})
export class SignInModule {
  static register(): DynamicModule {
    return {
      module: SignInModule,
      controllers: [SignInController, OwnPasswordController],
      providers: [
        { provide: SIGN_IN_HANDLERS, useValue: signInHandlers },
        { provide: OWN_PASSWORD_HANDLERS, useValue: ownPasswordHandlers },
      ],
    };
  }
}
