import { Module, type DynamicModule } from "@nestjs/common";
import { MODULE_ACCESS_HANDLERS, type ModuleAccessHandlers } from "./application/module-access";
import { getModuleAccess, putUserModuleAccess } from "./entitlement.controller";
import { ModuleAccessController } from "./presentation/module-access.controller";

/** The handlers, bound to the port by token. */
export const moduleAccessHandlers: ModuleAccessHandlers = {
  getModuleAccess,
  putUserModuleAccess,
} as unknown as ModuleAccessHandlers;

/** PLATFORM'S MODULE ACCESS MODULE. It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class ModuleAccessModule {
  static register(): DynamicModule {
    return {
      module: ModuleAccessModule,
      controllers: [ModuleAccessController],
      providers: [{ provide: MODULE_ACCESS_HANDLERS, useValue: moduleAccessHandlers }],
    };
  }
}
