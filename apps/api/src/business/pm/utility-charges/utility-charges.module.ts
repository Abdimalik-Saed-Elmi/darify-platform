import { Module, type DynamicModule } from "@nestjs/common";
import { UTILITY_CHARGE_HANDLERS, type UtilityChargeHandlers } from "./application/utility-charges";
import {
  createUtilityCharge,
  createUtilityChargesBulk,
  deleteUtilityCharge,
  getMeterReport,
  invoicePendingCharges,
  listUtilityCharges,
  listUtilityChargeUnits,
} from "./infrastructure/utility-charge-handlers";
import { UtilityChargesController } from "./presentation/utility-charges.controller";

/** The handlers, bound to the port by token. */
export const utilityChargeHandlers: UtilityChargeHandlers = {
  listUtilityChargeUnits,
  getMeterReport,
  listUtilityCharges,
  createUtilityChargesBulk,
  invoicePendingCharges,
  createUtilityCharge,
  deleteUtilityCharge,
} as unknown as UtilityChargeHandlers;

/**
 * UTILITY CHARGES (Meter Readings billed on Invoices): every route of /financial/utility-charges on both mounts. The module registers the routes and
 * nothing in front of them: the guard chains (each mount's, then the Property Management write gate) are the composition root's.
 */
@Module({})
export class UtilityChargesModule {
  static register(): DynamicModule {
    return {
      module: UtilityChargesModule,
      controllers: [UtilityChargesController],
      providers: [{ provide: UTILITY_CHARGE_HANDLERS, useValue: utilityChargeHandlers }],
    };
  }
}
