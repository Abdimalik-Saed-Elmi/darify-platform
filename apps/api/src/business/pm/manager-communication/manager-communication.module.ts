import { Module, type DynamicModule } from "@nestjs/common";
import { getManagerCommunication } from "@/controller/manager/ManagerController";
import { MANAGER_COMMUNICATION_HANDLER } from "./application/manager-communication";
import { ManagerCommunicationController } from "./presentation/manager-communication.controller";

/** THE MANAGER'S COMMUNICATION SNAPSHOT (ADR-060). It registers the route and nothing in front of it: the guard chain is the composition root's. */
@Module({})
export class ManagerCommunicationModule {
  static register(): DynamicModule {
    return {
      module: ManagerCommunicationModule,
      controllers: [ManagerCommunicationController],
      providers: [{ provide: MANAGER_COMMUNICATION_HANDLER, useValue: getManagerCommunication }],
    };
  }
}
