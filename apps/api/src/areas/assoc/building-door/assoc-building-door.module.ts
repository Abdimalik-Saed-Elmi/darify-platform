import { Module, type DynamicModule } from "@nestjs/common";
import {
  AMEND_ASSOC_BUILDING_ATTACHMENT,
  AmendAssocBuildingAttachment,
  ASSOC_BUILDING_DOOR_STORE,
  CHANGE_ASSOC_COMMITTEE,
  CHANGE_ASSOC_SHARED_PARTS,
  ChangeAssocCommittee,
  ChangeAssocSharedParts,
  READ_ASSOC_BUILDING_PERIODS,
  ReadAssocBuildingPeriods,
  type AssocBuildingDoorStore,
} from "./application/assoc-building-door";
import { PrismaAssocBuildingDoor } from "./infrastructure/prisma-assoc-building-door";
import { AssocBuildingDoorController } from "./presentation/assoc-building-door.controller";

/**
 * THE ASSOCIATION'S BUILDING DOOR MODULE (assoc, issue #110): the four no-money routes of
 * /associations/buildings/:buildingId on the admin mount. The shape of the core modules (#103-#108): the controller
 * gets the application services by token; the services get their port bound here to the infrastructure. The guard
 * chain - the admin mount's, then the association Module switch - is the composition root's.
 */
@Module({})
export class AssocBuildingDoorModule {
  static register(): DynamicModule {
    const S = ASSOC_BUILDING_DOOR_STORE;
    return {
      module: AssocBuildingDoorModule,
      controllers: [AssocBuildingDoorController],
      providers: [
        PrismaAssocBuildingDoor,
        { provide: S, useExisting: PrismaAssocBuildingDoor },
        { provide: READ_ASSOC_BUILDING_PERIODS, useFactory: (s: AssocBuildingDoorStore) => new ReadAssocBuildingPeriods(s), inject: [S] },
        { provide: AMEND_ASSOC_BUILDING_ATTACHMENT, useFactory: (s: AssocBuildingDoorStore) => new AmendAssocBuildingAttachment(s), inject: [S] },
        { provide: CHANGE_ASSOC_SHARED_PARTS, useFactory: (s: AssocBuildingDoorStore) => new ChangeAssocSharedParts(s), inject: [S] },
        { provide: CHANGE_ASSOC_COMMITTEE, useFactory: (s: AssocBuildingDoorStore) => new ChangeAssocCommittee(s), inject: [S] },
      ],
    };
  }
}
