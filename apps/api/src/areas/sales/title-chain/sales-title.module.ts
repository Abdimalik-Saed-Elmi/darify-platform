import { Module, type DynamicModule } from "@nestjs/common";
import { SALES_TITLE, SALES_TITLE_STORE, SalesTitle, type SalesTitleStore } from "./application/sales-title";
import { PrismaSalesTitle } from "./infrastructure/prisma-sales-title";
import { SalesTitleController } from "./presentation/sales-title.controller";

/**
 * SALES' TITLE CHAIN AND INVENTORY ITEMS MODULE (sales, issue #194): the six no-money writes and five reads of
 * /sales/title and /sales/units/:unitId/inventory-item(s) on the admin mount. The shape of the building doors (#110):
 * the controller gets the application service by token; the service gets its port bound here to the infrastructure.
 * The guard chain - the admin mount's, then the sales Module switch, then the evidence's multer - is the composition
 * root's.
 */
@Module({})
export class SalesTitleModule {
  static register(): DynamicModule {
    return {
      module: SalesTitleModule,
      controllers: [SalesTitleController],
      providers: [
        PrismaSalesTitle,
        { provide: SALES_TITLE_STORE, useExisting: PrismaSalesTitle },
        { provide: SALES_TITLE, useFactory: (s: SalesTitleStore) => new SalesTitle(s), inject: [SALES_TITLE_STORE] },
      ],
    };
  }
}
