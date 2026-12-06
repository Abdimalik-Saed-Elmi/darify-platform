/*
 * THE HARNESS LANE `m2-owner-tenant-financials` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { requireManagerScope } from "@/utils/manager-scope";
import { getTenantInvoice, getTenantWaafiPaymentStatus, listTenantInvoices, listTenantPayments } from "@/controller/tenant/TenantInvoiceController";
import { getPropertyOwnerFinancialsOverview } from "@/controller/property-owner/PropertyOwnerFinancialsController";
import { getMyOwnerInvoice, getMyOwnerInvoicePayment, getOwnerPortalPdfContext, listMyOwnerInvoicePayments, listMyOwnerInvoices } from "@/controller/property-owner/PropertyOwnerInvoiceController";
import { getManagerFinancialsOverview } from "@/controller/manager/ManagerFinancialsController";

export function mount(app: Express): void {
  /*
   * M2 lane `m2-owner-tenant-financials` (ticket 48): the 11 read routes of tenant/invoices,
   * tenant/payments, property-owner/owner-invoices, property-owner/owner-invoice-payments,
   * property-owner/financials, property-owner/pdf-context and manager/financials.
   *
   * All three portals are BUILT HERE as m2-core-manager and m2-leases built them: the APPLICATION'S
   * OWN HANDLER FUNCTIONS, by import, at THE APPLICATION'S OWN PATHS, behind the portal's own
   * middleware in its own order ((authenticate: harness), requireWritableCompany, checkRole, and for
   * the manager requireManagerScope). What is harness is the subset. Only GETs are registered.
   */
  // tenant: TenantPortal.Routes.ts:27-29 then :39-46, in that file's registration order.
  const tenant = Router();
  tenant.use(requireWritableCompany);
  tenant.use(checkRole([UserRole.TENANT]));
  tenant.get("/invoices", listTenantInvoices);
  tenant.get("/payments", listTenantPayments);
  tenant.get("/invoices/:invoiceId", getTenantInvoice);
  tenant.get("/invoices/:invoiceId/waafi-status/:referenceId", getTenantWaafiPaymentStatus);
  app.use("/api/v1/tenant", tenant);

  // property-owner: PropertyOwner.Routes.ts:24-26 then :29 and :37-41, in that file's order.
  const propertyOwner = Router();
  propertyOwner.use(requireWritableCompany);
  propertyOwner.use(checkRole([UserRole.PROPERTY_OWNER]));
  propertyOwner.get("/financials", getPropertyOwnerFinancialsOverview);
  propertyOwner.get("/owner-invoices", listMyOwnerInvoices);
  propertyOwner.get("/owner-invoices/:ownerInvoiceId", getMyOwnerInvoice);
  propertyOwner.get("/owner-invoice-payments", listMyOwnerInvoicePayments);
  propertyOwner.get("/owner-invoice-payments/:paymentId", getMyOwnerInvoicePayment);
  propertyOwner.get("/pdf-context", getOwnerPortalPdfContext);
  app.use("/api/v1/property-owner", propertyOwner);

  // manager: Manager.Routes.ts:59-62 then :66.
  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  manager.get("/financials", getManagerFinancialsOverview);
  app.use("/api/v1/manager", manager);
  return;
}
