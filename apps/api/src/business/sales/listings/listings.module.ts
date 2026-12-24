import { Module, type DynamicModule } from "@nestjs/common";
import { LISTINGS_HANDLERS, type ListingsHandlers } from "./application/listings";
import { ListingsController } from "./presentation/listings.controller";

/**
 * LISTINGS, AND A BUILDING PUT INTO SALES (ADR-060). It registers the routes and nothing in front of them: the guard chain is the
 * composition root's. The handlers are handed in there too, because a listing shows the tenancy a buyer takes over, which only
 * Property Management can read and sales may not import (ADR-041(c)).
 */
@Module({})
export class ListingsModule {
  static register(handlers: ListingsHandlers): DynamicModule {
    return {
      module: ListingsModule,
      controllers: [ListingsController],
      providers: [{ provide: LISTINGS_HANDLERS, useValue: handlers }],
    };
  }
}
