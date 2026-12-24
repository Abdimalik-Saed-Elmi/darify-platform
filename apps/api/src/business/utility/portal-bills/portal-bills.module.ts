import { Module, type DynamicModule } from "@nestjs/common";
import { getUnitStatementReminderContextHandler, sendUnitPendingStatementHandler } from "@/controller/utility/UnitStatementReminderController";
import { listUtilityBills, createUtilityBill, createBulkUtilityBills, getUtilityBill, updateUtilityBill, sendUtilityBill, markUtilityBillPaid, deleteUtilityBill } from "@/controller/utility/UtilityBillController";
import { getUtilityBillReminderContextHandler, getUtilityBillSendContextHandler, sendUtilityBillReminderHandler } from "@/controller/utility/UtilityBillReminderController";
import { listPropertyBuildings, listOccupiedUnitsForBilling, getUnitBillingContext, getUnitPendingBills } from "@/controller/utility/UtilityPortalController";
import { PORTAL_BILLS_HANDLERS, type PortalBillsHandlers } from "./application/portal-bills";
import { PortalBillsController } from "./presentation/portal-bills.controller";

/** The handlers, bound to the port by token. */
export const portalBillsHandlers: PortalBillsHandlers = {
  listPropertyBuildings,
  listOccupiedUnitsForBilling,
  getUnitPendingBills,
  getUnitStatementReminderContextHandler,
  sendUnitPendingStatementHandler,
  getUnitBillingContext,
  listUtilityBills,
  createBulkUtilityBills,
  createUtilityBill,
  getUtilityBill,
  updateUtilityBill,
  sendUtilityBill,
  markUtilityBillPaid,
  getUtilityBillSendContextHandler,
  getUtilityBillReminderContextHandler,
  sendUtilityBillReminderHandler,
  deleteUtilityBill,
} as unknown as PortalBillsHandlers;

/** THE SERVICE PROVIDER PORTAL'S UNITS AND BILLS (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class PortalBillsModule {
  static register(): DynamicModule {
    return {
      module: PortalBillsModule,
      controllers: [PortalBillsController],
      providers: [{ provide: PORTAL_BILLS_HANDLERS, useValue: portalBillsHandlers }],
    };
  }
}
