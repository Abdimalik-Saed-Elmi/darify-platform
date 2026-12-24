import { Module, type DynamicModule } from "@nestjs/common";
import { getManagerFinancialsOverview } from "@/controller/manager/ManagerFinancialsController";
import { MANAGER_FINANCIALS_HANDLERS, type ManagerFinancialsHandlers } from "./application/manager-financials";
import { ManagerFinancialsController } from "./presentation/manager-financials.controller";

/** The handler, bound to the port by token. */
export const managerFinancialsHandlers: ManagerFinancialsHandlers = { getManagerFinancialsOverview } as unknown as ManagerFinancialsHandlers;

/** THE MANAGER'S FINANCIALS: GET /manager/financials. The guard chain is the composition root's. */
@Module({})
export class ManagerFinancialsModule {
  static register(): DynamicModule {
    return {
      module: ManagerFinancialsModule,
      controllers: [ManagerFinancialsController],
      providers: [{ provide: MANAGER_FINANCIALS_HANDLERS, useValue: managerFinancialsHandlers }],
    };
  }
}
