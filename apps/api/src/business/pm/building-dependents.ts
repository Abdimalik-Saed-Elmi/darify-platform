import prisma from "@/lib/prisma";
import type { BuildingPmDependents } from "@/business/core/building/application/delete-building";

/**
 * Property Management's answer to core's question "does anything of yours still stand on this Building?"
 * (issue #107, B6: a Building with dependencies cannot be deleted).
 *
 * Staff assignments and maintenance requests are pm's models, so core may not count them (areas.ts: core
 * reads only kernel). Core declares the port; pm implements it; the composition root
 * (src/routes/nest/ported-routes.ts) binds the two - as platform's companyWritability is bound. The two
 * counts are exactly the Express handler's (deleteBuilding, BuildingController.ts at the pinned ref).
 */
export const pmBuildingDependents: BuildingPmDependents = {
  async count(buildingId: string) {
    const [staffAssignments, maintenanceRequests] = await Promise.all([
      prisma.staffAssignment.count({ where: { buildingId, isDeleted: false, isActive: true } }),
      prisma.maintenanceRequest.count({ where: { buildingId, isDeleted: false } }),
    ]);
    return { staffAssignments, maintenanceRequests };
  },
};
