/*
 * THE HARNESS LANE `m2-financial-admin` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { authorize } from "@/middlewares/auth";
import financialRoutes from "@/routes/admin/financial/Financial.Routes";

// ADR-060: the /payments reads left Financial.Routes.ts; NestJS serves them (src/business/pm/payments).
export const ported = [
  "GET /api/v1/admin/financial/payments",
  "GET /api/v1/admin/financial/payments/:paymentId",
  "GET /api/v1/admin/financial/payments/:paymentId/receipt-context",
  "GET /api/v1/admin/financial/tenants/:tenantId/payment-context",
  // and the /owner-invoices reads (src/business/pm/owner-invoices)
  "GET /api/v1/admin/financial/owner-invoices/kpis",
  "GET /api/v1/admin/financial/owner-invoices/draft",
  "GET /api/v1/admin/financial/owner-invoices/generate/preview",
  "GET /api/v1/admin/financial/owner-invoices",
  "GET /api/v1/admin/financial/owner-invoices/:ownerInvoiceId",
  "GET /api/v1/admin/financial/owner-invoices/:ownerInvoiceId/message-context",
  // and the /utility-charges reads (src/business/pm/utility-charges)
  "GET /api/v1/admin/financial/utility-charges/units",
  "GET /api/v1/admin/financial/utility-charges/report",
  "GET /api/v1/admin/financial/utility-charges",
  // and the status of a WaafiPay payment (src/business/pm/invoices)
  "GET /api/v1/admin/financial/invoices/:invoiceId/waafi-status/:referenceId",
  // and the /owner-invoice-payments reads (src/business/pm/owner-invoices) and /owner-payments (src/business/pm/owner-payments)
  "GET /api/v1/admin/financial/owner-invoice-payments",
  "GET /api/v1/admin/financial/owner-invoice-payments/:paymentId",
  "GET /api/v1/admin/financial/owner-invoice-payments/:paymentId/message-context",
  "GET /api/v1/admin/financial/owner-payments",
  // and whether WaafiPay is set up (src/business/pm/invoices)
  "GET /api/v1/admin/financial/waafipay/availability",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-financial-admin`, PORTED BY TICKET 66 from origin/m2-financial-admin-hygiene-1126
   * (43cb50c4), unchanged: the 28 read routes of admin/financial, the application's own routers
   * imported whole, at routes/admin/index.ts:224-225 (re-read on main), behind requireWritableCompany
   * and authorize(ADMIN). Their write registrations are mounted too; the comparator issues GETs only.
   */
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/financial", financialRoutes); // admin/index.ts:225
  app.use("/api/v1/admin", admin);
  return;
}
