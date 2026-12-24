import { Module, type DynamicModule } from "@nestjs/common";
import { checkDoubleSale, getHold, listHolds, previewDoubleSale, printHold, resolveHold } from "@/controller/admin/sales/TitleController";
import { TITLE_HOLDS_HANDLERS, type TitleHoldsHandlers } from "./application/title-holds";
import { TitleHoldsController } from "./presentation/title-holds.controller";

/** The handlers, bound to the port by token. */
export const titleHoldsHandlers: TitleHoldsHandlers = {
  previewDoubleSale,
  checkDoubleSale,
  listHolds,
  getHold,
  printHold,
  resolveHold,
} as unknown as TitleHoldsHandlers;

/** THE DOUBLE-SALE CHECK AND ITS HOLDS (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class TitleHoldsModule {
  static register(): DynamicModule {
    return {
      module: TitleHoldsModule,
      controllers: [TitleHoldsController],
      providers: [{ provide: TITLE_HOLDS_HANDLERS, useValue: titleHoldsHandlers }],
    };
  }
}
