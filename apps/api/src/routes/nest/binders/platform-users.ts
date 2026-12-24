import { RequestMethod } from "@nestjs/common";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { PlatformUsersModule } from "@/platform/platform-users/platform-users.module";
import {
  USER_DELETE_ROUTE,
  USER_INVITE_ROUTE,
  USER_RESET_APP_ROUTE,
  USER_ROUTE,
  USER_SETUP_ROUTE,
  USER_UNLOCK_ROUTE,
  USER_UPDATE_ROUTE,
  USERS_ROUTE,
} from "@/platform/platform-users/presentation/platform-users.routes";
import type { AreaBinder } from "./index";

const { DELETE, GET, POST, PUT } = RequestMethod;

/** PLATFORM STAFF'S LOGINS (ADR-060, lane 4): /global/user behind the global mount's guards and nothing more. */
export const platformUsersBinder: AreaBinder = {
  area: "lane 4: platform staff's logins",
  modules: () => [PlatformUsersModule.register()],
  bind(ctx) {
    ctx.gateway.use(undecodableParamOf(ctx.chains.global, [USER_ROUTE, USER_UPDATE_ROUTE, USER_DELETE_ROUTE, USER_UNLOCK_ROUTE, USER_RESET_APP_ROUTE, USER_INVITE_ROUTE]));
    ctx.consumer.apply(ctx.chains.global).forRoutes(
      { path: USER_SETUP_ROUTE, method: POST },
      { path: USERS_ROUTE, method: GET },
      { path: USER_ROUTE, method: GET },
      { path: USER_UPDATE_ROUTE, method: PUT },
      { path: USER_DELETE_ROUTE, method: DELETE },
      { path: USER_UNLOCK_ROUTE, method: POST },
      { path: USER_RESET_APP_ROUTE, method: POST },
      { path: USER_INVITE_ROUTE, method: POST },
    );
  },
};
