/*
 * THE HARNESS LANE `m2-utility-billing` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { authorize } from "@/middlewares/auth";
import utilityCompanyRoutes from "@/routes/admin/utility/UtilityCompany.Routes";
import bulkUtilityBillRoutes from "@/routes/admin/utility/BulkUtilityBill.Routes";
import { listPropertyBuildings } from "@/controller/utility/UtilityPortalController";
import { getUtilityBill, listUtilityBills } from "@/controller/utility/UtilityBillController";
import { getUtilityBillReminderContextHandler, getUtilityBillSendContextHandler } from "@/controller/utility/UtilityBillReminderController";
import { getTenantUtilityBill, listTenantUtilityBills } from "@/controller/tenant/TenantPortalController";

/** ADR-060: served by NestJS (src/routes/nest/binders/reports.ts). */
export const ported = ["GET /api/v1/utility/dashboard"] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-utility-billing` (ticket 47): the 15 read routes of utility/bills,
   * admin/utility-companies, admin/bulk-utility-bills, tenant/utility-bills, utility/dashboard
   * and utility/property.
   *
   * admin: src/routes/admin/index.ts:100-104 then :233-235 - (authenticate: harness), then
   * requireWritableCompany, authorize(ADMIN), and the two utility mounts with NO requirePmForWrites
   * (admin/index.ts:129: "the utility area, not pm"). Both routers are imported WHOLE: between them
   * they register exactly this lane's 7 admin GETs and no other GET. Their write registrations are
   * mounted too; the comparator issues GETs only and enumerates GETs.
   */
  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/utility-companies", utilityCompanyRoutes);
  admin.use("/bulk-utility-bills", bulkUtilityBillRoutes);
  app.use("/api/v1/admin", admin);

  /*
   * utility: routes/utility/index.ts:41-43 then its own registrations - requireWritableCompany,
   * checkRole([UTILITY_ADMIN]), and the six reads of this lane in that file's own order. BUILT HERE
   * as m2-core-manager built the utility portal: the APPLICATION'S OWN HANDLER FUNCTIONS, by import,
   * at THE APPLICATION'S OWN PATHS. What is harness is the subset.
   */
  const utility = Router();
  utility.use(requireWritableCompany);
  utility.use(checkRole([UserRole.UTILITY_ADMIN]));
  // ADR-060: /dashboard is served by NestJS; see `ported`.
  utility.get("/property/buildings", listPropertyBuildings);
  utility.get("/bills", listUtilityBills);
  utility.get("/bills/:billId", getUtilityBill);
  utility.get("/bills/:billId/send-context", getUtilityBillSendContextHandler);
  utility.get("/bills/:billId/reminder-context", getUtilityBillReminderContextHandler);
  app.use("/api/v1/utility", utility);

  // tenant: TenantPortal.Routes.ts:27-29 then :37-38 - the two utility-bill reads, built as m2-leases built its four.
  const tenant = Router();
  tenant.use(requireWritableCompany);
  tenant.use(checkRole([UserRole.TENANT]));
  tenant.get("/utility-bills", listTenantUtilityBills);
  tenant.get("/utility-bills/:billId", getTenantUtilityBill);
  app.use("/api/v1/tenant", tenant);
  return;
}
