/*
 * THE HARNESS LANE `m2-admin-reports` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { authorize } from "@/middlewares/auth";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

/** ADR-060: the 23 reads are served by NestJS on the admin mount (src/routes/nest/binders/reports.ts). */
export const ported = [
  "GET /api/v1/admin/reports/dashboard-financials",
  "GET /api/v1/admin/reports/maintenance-summary",
  "GET /api/v1/admin/reports/rent-collection",
  "GET /api/v1/admin/reports/expenses",
  "GET /api/v1/admin/reports/occupancy-vacancy",
  "GET /api/v1/admin/reports/maintenance-costs",
  "GET /api/v1/admin/reports/tenant-history",
  "GET /api/v1/admin/reports/tenant-statement",
  "GET /api/v1/admin/reports/account-statement",
  "GET /api/v1/admin/reports/monthly-income",
  "GET /api/v1/admin/reports/overdue",
  "GET /api/v1/admin/reports/outstanding",
  "GET /api/v1/admin/reports/occupancy",
  "GET /api/v1/admin/reports/lease-analytics",
  "GET /api/v1/admin/reports/expense-analysis",
  "GET /api/v1/admin/reports/building-performance",
  "GET /api/v1/admin/reports/stock-valuation",
  "GET /api/v1/admin/reports/utility-profit",
  "GET /api/v1/admin/reports/communication/sms-delivery",
  "GET /api/v1/admin/reports/communication/sms-failed",
  "GET /api/v1/admin/reports/communication/sms-by-building",
  "GET /api/v1/admin/reports/communication/rent-reminder-effectiveness",
  "GET /api/v1/admin/reports/communication/sms-export",
] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-admin-reports`, PORTED BY TICKET 66 from origin/m2-reports-admin (a4585f77),
   * unchanged: Report.Routes.ts (23 GETs and nothing else) imported whole at routes/admin/index.ts:241,
   * behind requireWritableCompany and authorize(ADMIN), with registerBooksModulePorts() as src/index.ts
   * calls it (the reports closure reaches books.service.ts). The branch's coverage-plant hook
   * (`mountedReportRoutes`) is NOT ported: ticket 66 runs retakes, not plants.
   */
  registerBooksModulePorts();
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  // TICKET 66 follow-up: GET /communication/sms-by-building is mounted again - OWNER-RULED #32 (a) (scripts/owner-ruled-differences.json); its 500-vs-200 is declared, needsReviewer.
  // ADR-060: /reports is served by NestJS; see `ported`.
  app.use("/api/v1/admin", admin);
  return;
}
