/*
 * THE HARNESS LANE `m2-reports-manager` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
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
import reportRoutes from "@/routes/admin/report/Report.Routes";

export function mount(app: Express): void {
  /*
   * M2 lane `m2-reports-manager`, PORTED BY TICKET 66 from origin/m2-reports-manager (1653688e),
   * unchanged: the same Report.Routes.ts under the manager portal's own chain.
   */
  const manager = Router();
  manager.use(requireWritableCompany);
  manager.use(checkRole([UserRole.MANAGER]));
  manager.use(requireManagerScope);
  // TICKET 66 follow-up: GET /communication/sms-by-building is mounted again - OWNER-RULED #32 (a) (scripts/owner-ruled-differences.json); its 500-vs-200 is declared, needsReviewer.
  manager.use("/reports", reportRoutes);
  app.use("/api/v1/manager", manager);
  return;
}
