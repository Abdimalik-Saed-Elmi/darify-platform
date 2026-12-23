import { Module, type DynamicModule } from "@nestjs/common";
import {
  ADD_BUILDING_TITLE_EVIDENCE,
  AddBuildingTitleEvidence,
  CREATE_BUILDING_TITLE_CHAINS,
  CreateBuildingTitleChains,
  END_SALES_BUILDING,
  EndSalesBuilding,
  READ_SALES_BUILDING_PERIODS,
  ReadSalesBuildingPeriods,
  SALES_BUILDING_DOOR_STORE,
  type SalesBuildingDoorStore,
} from "./application/sales-building-door";
import { PrismaSalesBuildingDoor } from "./infrastructure/prisma-sales-building-door";
import { SalesBuildingDoorController } from "./presentation/sales-building-door.controller";

/**
 * SALES' BUILDING DOOR MODULE (sales, issue #110): the four no-money routes of /sales/buildings/:buildingId on the
 * admin mount. The shape of the core modules (#103-#108): the controller gets the application services by token; the
 * services get their port bound here to the infrastructure. The guard chain - the admin mount's, then the sales
 * Module switch - is the composition root's.
 */
@Module({})
export class SalesBuildingDoorModule {
  static register(): DynamicModule {
    const S = SALES_BUILDING_DOOR_STORE;
    return {
      module: SalesBuildingDoorModule,
      controllers: [SalesBuildingDoorController],
      providers: [
        PrismaSalesBuildingDoor,
        { provide: S, useExisting: PrismaSalesBuildingDoor },
        { provide: READ_SALES_BUILDING_PERIODS, useFactory: (s: SalesBuildingDoorStore) => new ReadSalesBuildingPeriods(s), inject: [S] },
        { provide: END_SALES_BUILDING, useFactory: (s: SalesBuildingDoorStore) => new EndSalesBuilding(s), inject: [S] },
        { provide: CREATE_BUILDING_TITLE_CHAINS, useFactory: (s: SalesBuildingDoorStore) => new CreateBuildingTitleChains(s), inject: [S] },
        { provide: ADD_BUILDING_TITLE_EVIDENCE, useFactory: (s: SalesBuildingDoorStore) => new AddBuildingTitleEvidence(s), inject: [S] },
      ],
    };
  }
}
