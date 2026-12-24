import { Module, type DynamicModule } from "@nestjs/common";
import { createBranchUser, deleteBranchUser, getBranchUserById, getBranchUsers, updateBranchUser } from "@/controller/admin/branch/BranchUsers.Controller";
import { BRANCH_USER_HANDLERS, type BranchUserHandlers } from "./application/branch-users";
import { BranchUsersController } from "./presentation/branch-users.controller";

/** The handlers, bound to the port by token. */
export const branchUserHandlers: BranchUserHandlers = {
  getBranchUsers,
  getBranchUserById,
  createBranchUser,
  updateBranchUser,
  deleteBranchUser,
} as unknown as BranchUserHandlers;

/**
 * PLATFORM'S BUILDING LOGINS MODULE (ADR-060). It registers the routes and nothing in front of them: the guard chain (the
 * admin mount's) is the composition root's, exactly as the Express mount owned it.
 */
@Module({})
export class BranchUsersModule {
  static register(): DynamicModule {
    return {
      module: BranchUsersModule,
      controllers: [BranchUsersController],
      providers: [{ provide: BRANCH_USER_HANDLERS, useValue: branchUserHandlers }],
    };
  }
}
