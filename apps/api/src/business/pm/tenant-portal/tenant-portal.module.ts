import { Module, type DynamicModule } from "@nestjs/common";
import {
  getTenantDashboard,
  listTenantLeases,
  getTenantLease,
  listTenantLeaseSchedules,
  listTenantLeasePayments,
  listTenantMaintenanceRequests,
  listTenantUtilityBills,
  getTenantUtilityBill,
} from "@/controller/tenant/TenantPortalController";
import {
  listTenantInvoices,
  listTenantPayments,
  getTenantInvoice,
  payTenantInvoiceWaafi,
  getTenantWaafiPaymentStatus,
  cancelTenantWaafiPayment,
} from "@/controller/tenant/TenantInvoiceController";
import { TENANT_PORTAL_HANDLERS, type TenantPortalHandlers } from "./application/tenant-portal";
import { TenantPortalController } from "./presentation/tenant-portal.controller";

/** The handlers, bound to the port by token. */
export const tenantPortalHandlers: TenantPortalHandlers = {
  getTenantDashboard,
  listTenantLeases,
  getTenantLease,
  listTenantLeaseSchedules,
  listTenantLeasePayments,
  listTenantMaintenanceRequests,
  listTenantUtilityBills,
  getTenantUtilityBill,
  listTenantInvoices,
  listTenantPayments,
  getTenantInvoice,
  payTenantInvoiceWaafi,
  getTenantWaafiPaymentStatus,
  cancelTenantWaafiPayment,
} as unknown as TenantPortalHandlers;

/** THE TENANT'S PORTAL (ADR-060). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class TenantPortalModule {
  static register(): DynamicModule {
    return {
      module: TenantPortalModule,
      controllers: [TenantPortalController],
      providers: [{ provide: TENANT_PORTAL_HANDLERS, useValue: tenantPortalHandlers }],
    };
  }
}
