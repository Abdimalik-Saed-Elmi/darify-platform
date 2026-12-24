import { Module, type DynamicModule } from "@nestjs/common";
import { createSalesOffer, getSalesDeal, listSalesDeals } from "@/controller/admin/sales/DealController";
import { DEALS_HANDLERS, type DealsHandlers } from "./application/deals";
import { DealsController } from "./presentation/deals.controller";

/** The handlers, bound to the port by token. */
export const dealsHandlers: DealsHandlers = {
  listSalesDeals,
  createSalesOffer,
  getSalesDeal,
} as unknown as DealsHandlers;

/** THE DEALS OF A SALE (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class DealsModule {
  static register(): DynamicModule {
    return {
      module: DealsModule,
      controllers: [DealsController],
      providers: [{ provide: DEALS_HANDLERS, useValue: dealsHandlers }],
    };
  }
}
