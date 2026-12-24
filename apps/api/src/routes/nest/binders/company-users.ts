import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { CompanyUsersModule } from "@/platform/company-users/company-users.module";
import {
  USERS_ROUTES,
  USER_RESET_APP_ROUTES,
  USER_ROUTES,
  USER_STATUS_ROUTES,
  USER_TWO_FACTOR_ROUTES,
  USER_UNLOCK_ROUTES,
} from "@/platform/company-users/presentation/company-users.routes";
import type { AreaBinder } from "./index";

const { DELETE, GET, PATCH, POST, PUT } = RequestMethod;

/**
 * A COMPANY'S USERS (ADR-060, lane 4): /admin/users behind the admin mount's guards and /manager/users behind the manager
 * mount's, and nothing more: what a manager may see or change is decided in the handlers, from the scope those guards set.
 */
export const companyUsersBinder: AreaBinder = {
  area: "lane 4: a Company's users",
  modules: () => [CompanyUsersModule.register()],
  bind(ctx) {
    for (const mount of ["admin", "manager"] as const) {
      ctx.gateway.use(undecodableParamOf(ctx.chains[mount], [USER_ROUTES, USER_TWO_FACTOR_ROUTES, USER_STATUS_ROUTES, USER_UNLOCK_ROUTES, USER_RESET_APP_ROUTES].map((routes) => routes[mount])));
      ctx.consumer.apply(ctx.chains[mount]).forRoutes(
        { path: USERS_ROUTES[mount], method: GET },
        { path: USERS_ROUTES[mount], method: POST },
        { path: USER_ROUTES[mount], method: GET },
        { path: USER_ROUTES[mount], method: PUT },
        { path: USER_TWO_FACTOR_ROUTES[mount], method: PATCH },
        { path: USER_STATUS_ROUTES[mount], method: PATCH },
        { path: USER_UNLOCK_ROUTES[mount], method: PATCH },
        { path: USER_RESET_APP_ROUTES[mount], method: PATCH },
        { path: USER_ROUTES[mount], method: DELETE },
      );
    }
  },
};
