/*
 * THE HARNESS LANE `m2-financial-manager` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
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
import financialRoutes from "@/routes/admin/financial/Financial.Routes";

// ADR-060: the /payments reads left Financial.Routes.ts; NestJS serves them (src/business/pm/payments).
export const ported = [
  "GET /api/v1/manager/financial/payments",
  "GET /api/v1/manager/financial/payments/:paymentId",
  "GET /api/v1/manager/financial/payments/:paymentId/receipt-context",
  "GET /api/v1/manager/financial/tenants/:tenantId/payment-context",
  // and the /owner-invoices reads (src/business/pm/owner-invoices)
  "GET /api/v1/manager/financial/owner-invoices/kpis",
  "GET /api/v1/manager/financial/owner-invoices/draft",
  "GET /api/v1/manager/financial/owner-invoices/generate/preview",
  "GET /api/v1/manager/financial/owner-invoices",
  "GET /api/v1/manager/financial/owner-invoices/:ownerInvoiceId",
  "GET /api/v1/manager/financial/owner-invoices/:ownerInvoiceId/message-context",
  // and the /utility-charges reads (src/business/pm/utility-charges)
  "GET /api/v1/manager/financial/utility-charges/units",
  "GET /api/v1/manager/financial/utility-charges/report",
  "GET /api/v1/manager/financial/utility-charges",
  // and the status of a WaafiPay payment (src/business/pm/invoices)
  "GET /api/v1/manager/financial/invoices/:invoiceId/waafi-status/:referenceId",
  // and the /owner-invoice-payments reads (src/business/pm/owner-invoices) and /owner-payments (src/business/pm/owner-payments)
  "GET /api/v1/manager/financial/owner-invoice-payments",
  "GET /api/v1/manager/financial/owner-invoice-payments/:paymentId",
  "GET /api/v1/manager/financial/owner-invoice-payments/:paymentId/message-context",
  "GET /api/v1/manager/financial/owner-payments",
  // and whether WaafiPay is set up (src/business/pm/invoices)
  "GET /api/v1/manager/financial/waafipay/availability",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-financial-manager`, PORTED BY TICKET 66 from origin/m2-financial-manager-retake-0818
   * (d76831b1), unchanged: the same two routers under the manager portal, Manager.Routes.ts:107-108
   * (re-read on main), behind requireWritableCompany, checkRole([MANAGER]) and requireManagerScope.
   */
  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  manager.use("/financial", financialRoutes);
  app.use("/api/v1/manager", manager);
  return;
}
