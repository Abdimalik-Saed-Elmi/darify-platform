import { Router } from "express";
import {
  createMaintenanceRequest,
  deleteMaintenanceRequest,
  getMaintenanceById,
  listMaintenanceRequests,
  updateMaintenanceRequest,
} from "@/controller/admin/building/BuildingMaintenanceController";

// pm's building/branch maintenance-request router. #121 moved it out of Building.Routes.ts (the
// buildings/core module's router file) so that the routers that mount it load no module router file,
// and deleting the module's routers leaves it standing. Same routes, same handlers, same order.
function buildMaintenanceRoutes(): Router {
  const router = Router({ mergeParams: true });
  router.get("/", listMaintenanceRequests);
  router.post("/", createMaintenanceRequest);
  router.get("/:maintenanceId", getMaintenanceById);
  router.put("/:maintenanceId", updateMaintenanceRequest);
  router.delete("/:maintenanceId", deleteMaintenanceRequest);
  return router;
}

export const buildingMaintenanceRoutes = buildMaintenanceRoutes();
