import { Module, type DynamicModule } from "@nestjs/common";
import {
  getPropertyOwnerDashboard,
  listPropertyOwnerUnits,
  getPropertyOwnerUnitById,
  listPropertyOwnerMaintenanceRequests,
  getPropertyOwnerMaintenanceById,
} from "@/controller/property-owner/PropertyOwnerController";
import { getPropertyOwnerFinancialsOverview } from "@/controller/property-owner/PropertyOwnerFinancialsController";
import {
  listMyOwnerInvoices,
  getMyOwnerInvoice,
  listMyOwnerInvoicePayments,
  getMyOwnerInvoicePayment,
  getOwnerPortalPdfContext,
} from "@/controller/property-owner/PropertyOwnerInvoiceController";
import { OWNER_PORTAL_HANDLERS, type OwnerPortalHandlers } from "./application/owner-portal";
import { OwnerPortalController } from "./presentation/owner-portal.controller";

/** The handlers, bound to the port by token. */
export const ownerPortalHandlers: OwnerPortalHandlers = {
  getPropertyOwnerDashboard,
  getPropertyOwnerFinancialsOverview,
  listPropertyOwnerUnits,
  getPropertyOwnerUnitById,
  listPropertyOwnerMaintenanceRequests,
  getPropertyOwnerMaintenanceById,
  listMyOwnerInvoices,
  getMyOwnerInvoice,
  listMyOwnerInvoicePayments,
  getMyOwnerInvoicePayment,
  getOwnerPortalPdfContext,
} as unknown as OwnerPortalHandlers;

/** THE OWNER'S PORTAL (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class OwnerPortalModule {
  static register(): DynamicModule {
    return {
      module: OwnerPortalModule,
      controllers: [OwnerPortalController],
      providers: [{ provide: OWNER_PORTAL_HANDLERS, useValue: ownerPortalHandlers }],
    };
  }
}
