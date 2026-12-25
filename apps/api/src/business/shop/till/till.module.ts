import { Module, type DynamicModule } from "@nestjs/common";
import {
  createPosSale,
  getPosCatalog,
  getPosSaleById,
  getPosTenantLedger,
  getTenantUnitsForPos,
  listPosLedgers,
  listPosSales,
  recordPosTenantPayment,
  removePosSale,
  voidPosSale,
} from "@/controller/admin/pos/PosController";
import { TILL_HANDLERS, type TillHandlers } from "./application/till";
import { TillController } from "./presentation/till.controller";

/** The handlers, bound to the port by token. */
export const tillHandlers: TillHandlers = {
  getPosCatalog,
  getTenantUnitsForPos,
  listPosSales,
  createPosSale,
  getPosSaleById,
  voidPosSale,
  removePosSale,
  listPosLedgers,
  getPosTenantLedger,
  recordPosTenantPayment,
} as unknown as TillHandlers;

/**
 * THE TILL MODULE (ADR-060). It registers the routes and nothing in front of them: each mount's guard chain, and the manager
 * mount's tenant checks, are the composition root's, exactly as the Express router file and its mounts owned them.
 */
@Module({})
export class TillModule {
  static register(): DynamicModule {
    return {
      module: TillModule,
      controllers: [TillController],
      providers: [{ provide: TILL_HANDLERS, useValue: tillHandlers }],
    };
  }
}
