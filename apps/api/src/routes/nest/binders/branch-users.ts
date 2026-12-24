import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { BranchUsersModule } from "@/platform/branch-users/branch-users.module";
import { BRANCH_USER_BY_ID_ROUTE, BRANCH_USERS_ROUTE } from "@/platform/branch-users/presentation/branch-users.routes";
import type { AreaBinder } from "./index";

const { DELETE, GET, POST, PUT } = RequestMethod;

/**
 * A BUILDING'S LOGINS (ADR-060, lane 3). BranchUsers.Routes.ts was mounted at /admin/branches/:branchId/users behind the admin
 * mount's guards and no gate: the owner's ruling 1 of 16 November leaves the writes of /branches ungated
 * (src/platform/access/pm-write-gate.ts). An undecodable :param met the mount's guards alone.
 */
export const branchUsersBinder: AreaBinder = {
  area: "lane 3: a Building's logins",
  modules: () => [BranchUsersModule.register()],
  bind(ctx) {
    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [BRANCH_USERS_ROUTE, BRANCH_USER_BY_ID_ROUTE]));
    ctx.consumer.apply(ctx.chains.admin).forRoutes(
      { path: BRANCH_USERS_ROUTE, method: GET },
      { path: BRANCH_USER_BY_ID_ROUTE, method: GET },
      { path: BRANCH_USERS_ROUTE, method: POST },
      { path: BRANCH_USER_BY_ID_ROUTE, method: PUT },
      { path: BRANCH_USER_BY_ID_ROUTE, method: DELETE },
    );
  },
};
