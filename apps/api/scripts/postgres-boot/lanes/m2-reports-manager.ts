/*
 * THE HARNESS LANE `m2-reports-manager` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import type { Express } from "express";

/**
 * ADR-060: the 23 reports of the manager mount are served by NestJS (src/routes/nest/binders/reports.ts). serve-aggregate.ts serves
 * them through the production composition root and adds these claims to the route table.
 */
export const ported = [
  "GET /api/v1/manager/reports/dashboard-financials",
  "GET /api/v1/manager/reports/maintenance-summary",
  "GET /api/v1/manager/reports/rent-collection",
  "GET /api/v1/manager/reports/expenses",
  "GET /api/v1/manager/reports/occupancy-vacancy",
  "GET /api/v1/manager/reports/maintenance-costs",
  "GET /api/v1/manager/reports/tenant-history",
  "GET /api/v1/manager/reports/tenant-statement",
  "GET /api/v1/manager/reports/account-statement",
  "GET /api/v1/manager/reports/monthly-income",
  "GET /api/v1/manager/reports/overdue",
  "GET /api/v1/manager/reports/outstanding",
  "GET /api/v1/manager/reports/occupancy",
  "GET /api/v1/manager/reports/lease-analytics",
  "GET /api/v1/manager/reports/expense-analysis",
  "GET /api/v1/manager/reports/building-performance",
  "GET /api/v1/manager/reports/stock-valuation",
  "GET /api/v1/manager/reports/utility-profit",
  "GET /api/v1/manager/reports/communication/sms-delivery",
  "GET /api/v1/manager/reports/communication/sms-failed",
  "GET /api/v1/manager/reports/communication/sms-by-building",
  "GET /api/v1/manager/reports/communication/rent-reminder-effectiveness",
  "GET /api/v1/manager/reports/communication/sms-export",
] as const;

export function mount(_app: Express): void {
  /*
   * M2 lane `m2-reports-manager`, PORTED BY TICKET 66 from origin/m2-reports-manager (1653688e): the same Report.Routes.ts under
   * the manager portal's own chain. NestJS serves every route of it; see `ported`.
   * TICKET 66 follow-up: GET /communication/sms-by-building is mounted again - OWNER-RULED #32 (a) (scripts/owner-ruled-differences.json); its 500-vs-200 is declared, needsReviewer.
   */
  return;
}
