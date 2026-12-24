import { Module, type DynamicModule } from "@nestjs/common";
import { createUser, deleteUser, getAllUsers, getUserById, resetUserApp, unlockUser, updateUser } from "@/controller/global/user/UserController";
import { inviteUserToSetPassword } from "@/controller/global/user/UserInvitationController";
import { PLATFORM_USERS_HANDLERS, type PlatformUsersHandlers } from "./application/platform-users";
import { PlatformUsersController } from "./presentation/platform-users.controller";

/** The handlers, bound to the port by token. */
const handlers = {
  createUser,
  getAllUsers,
  getUserById,
  updateUser,
  deleteUser,
  unlockUser,
  resetUserApp,
  inviteUserToSetPassword,
} as unknown as PlatformUsersHandlers;

/** PLATFORM STAFF'S LOGINS. It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class PlatformUsersModule {
  static register(): DynamicModule {
    return {
      module: PlatformUsersModule,
      controllers: [PlatformUsersController],
      providers: [{ provide: PLATFORM_USERS_HANDLERS, useValue: handlers }],
    };
  }
}
