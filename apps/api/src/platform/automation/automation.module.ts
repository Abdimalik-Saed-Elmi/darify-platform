import { Module, type DynamicModule } from "@nestjs/common";
import { listAutomationJobs, runAutomationJob } from "@/controller/admin/automation/AutomationController";
import { AUTOMATION_HANDLERS, type AutomationHandlers } from "./application/automation";
import { AutomationController } from "./presentation/automation.controller";

/** The handlers, bound to the port by token. */
export const automationHandlers: AutomationHandlers = {
  listAutomationJobs,
  runAutomationJob,
} as unknown as AutomationHandlers;

/** PLATFORM'S AUTOMATION MODULE. It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class AutomationModule {
  static register(): DynamicModule {
    return {
      module: AutomationModule,
      controllers: [AutomationController],
      providers: [{ provide: AUTOMATION_HANDLERS, useValue: automationHandlers }],
    };
  }
}
