import { Module, type DynamicModule } from "@nestjs/common";
import { giveOwnerLoginHandler } from "./owner-login.controller";
import { OWNER_LOGIN_HANDLERS, type OwnerLoginHandlers } from "./application/owner-login";
import { OwnerLoginRouteController } from "./presentation/owner-login-route.controller";

/**
 * PLATFORM'S OWNER LOGIN MODULE (ADR-060). It registers the route and nothing in front of it: the guard chain (the admin
 * mount's) is the composition root's, exactly as the Express router file owned it.
 */
@Module({})
export class OwnerLoginModule {
  static register(): DynamicModule {
    return {
      module: OwnerLoginModule,
      controllers: [OwnerLoginRouteController],
      providers: [{ provide: OWNER_LOGIN_HANDLERS, useValue: { giveOwnerLoginHandler } as unknown as OwnerLoginHandlers }],
    };
  }
}
