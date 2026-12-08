import { Module, type DynamicModule } from "@nestjs/common";
import {
  CHANGE_PM_BUILDING_OWNER,
  ChangePmBuildingOwner,
  PM_BUILDING_DOOR_STORE,
  READ_PM_BUILDING_PERIODS,
  ReadPmBuildingPeriods,
  type PmBuildingDoorStore,
} from "./application/pm-building-door";
import { PrismaPmBuildingDoor } from "./infrastructure/prisma-pm-building-door";
import { PmBuildingDoorController } from "./presentation/pm-building-door.controller";

/**
 * PROPERTY MANAGEMENT'S BUILDING DOOR MODULE (pm, issue #110): the two no-money routes of /pm/buildings/:buildingId
 * on the admin mount - the periods read and the owner change. The shape of the core modules (#103-#108): the
 * controller gets the application services by token, never an infrastructure class; the services get their port
 * bound here to the infrastructure that implements it.
 *
 * The module registers the routes and nothing in front of them: the guard chain (the admin mount's, then the pm
 * write gate) is the composition root's, exactly as the Express router files - not the controller - owned it.
 */
@Module({})
export class PmBuildingDoorModule {
  static register(): DynamicModule {
    return {
      module: PmBuildingDoorModule,
      controllers: [PmBuildingDoorController],
      providers: [
        PrismaPmBuildingDoor,
        { provide: PM_BUILDING_DOOR_STORE, useExisting: PrismaPmBuildingDoor },
        { provide: READ_PM_BUILDING_PERIODS, useFactory: (s: PmBuildingDoorStore) => new ReadPmBuildingPeriods(s), inject: [PM_BUILDING_DOOR_STORE] },
        { provide: CHANGE_PM_BUILDING_OWNER, useFactory: (s: PmBuildingDoorStore) => new ChangePmBuildingOwner(s), inject: [PM_BUILDING_DOOR_STORE] },
      ],
    };
  }
}
