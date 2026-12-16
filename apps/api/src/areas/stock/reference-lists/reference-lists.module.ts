import { Module, type DynamicModule } from "@nestjs/common";
import { INVENTORY_CATEGORIES, SUPPLIERS, UNITS_OF_MEASURE } from "./application/reference-lists";
import { PrismaInventoryCategories, PrismaSuppliers, PrismaUnitsOfMeasure } from "./infrastructure/prisma-reference-lists";
import { ReferenceListsController } from "./presentation/reference-lists.controller";

/**
 * THE STOCK AREA'S REFERENCE LISTS MODULE (stock, issue #189): every route of /units-of-measure and /suppliers, and the
 * category routes of /inventory, on both mounts. The controller gets each port by token, never an infrastructure class;
 * the ports are bound here to the infrastructure that implements them.
 *
 * The module registers the routes and nothing in front of them: the guard chains (each mount's, and the Units of
 * Measure writes' own authorize(ADMIN)) are the composition root's, exactly as the Express router files - not the
 * controllers - owned them.
 */
@Module({})
export class StockReferenceListsModule {
  static register(): DynamicModule {
    return {
      module: StockReferenceListsModule,
      controllers: [ReferenceListsController],
      providers: [
        { provide: UNITS_OF_MEASURE, useClass: PrismaUnitsOfMeasure },
        { provide: SUPPLIERS, useClass: PrismaSuppliers },
        { provide: INVENTORY_CATEGORIES, useClass: PrismaInventoryCategories },
      ],
    };
  }
}
