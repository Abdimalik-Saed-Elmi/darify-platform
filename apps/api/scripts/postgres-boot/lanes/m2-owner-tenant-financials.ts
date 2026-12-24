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

// ADR-060: GET /manager/financials is served by NestJS (src/business/pm/manager-financials).
export const ported = [
  "GET /api/v1/manager/financials",
  // ADR-060: the Tenant's portal (src/routes/nest/binders/tenant-portal.ts).
  "GET /api/v1/tenant/invoices",
  "GET /api/v1/tenant/payments",
  "GET /api/v1/tenant/invoices/:invoiceId",
  "GET /api/v1/tenant/invoices/:invoiceId/waafi-status/:referenceId",
  // ADR-060: the Owner's portal (src/routes/nest/binders/owner-portal.ts).
  "GET /api/v1/property-owner/financials",
  "GET /api/v1/property-owner/owner-invoices",
  "GET /api/v1/property-owner/owner-invoices/:ownerInvoiceId",
  "GET /api/v1/property-owner/owner-invoice-payments",
  "GET /api/v1/property-owner/owner-invoice-payments/:paymentId",
  "GET /api/v1/property-owner/pdf-context",
] as const;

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
  // ADR-060: the Tenant's portal is served by NestJS; see `ported`.

  // ADR-060: the Owner's portal is served by NestJS; see `ported`.
  return;
}
