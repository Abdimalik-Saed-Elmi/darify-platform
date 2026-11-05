import { Router } from "express";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import {
  createBuilding,
  deleteBuilding,
  getAllBuildings,
  getBuildingById,
  getBuildingReport,
  toggleBuildingStatus,
  updateBuilding,
  uploadBuildingGallery,
  uploadBuildingImage,
} from "@/controller/admin/building/BuildingController";
import {
  createUnit,
  createUnitsBulk,
  deleteUnit,
  getUnitById,
  listUnits,
  updateUnit,
} from "@/controller/admin/building/BuildingUnitController";
import {
  createMaintenanceRequest,
  deleteMaintenanceRequest,
  getMaintenanceById,
  listMaintenanceRequests,
  updateMaintenanceRequest,
} from "@/controller/admin/building/BuildingMaintenanceController";

function buildCoreRoutes(
  useBranchId: boolean,
  options: { allowCreate?: boolean } = {},
): Router {
  const router = Router();
  const id = useBranchId ? ":branchId" : ":buildingId";
  const allowCreate = options.allowCreate !== false;

  router.get("/", getAllBuildings);
  if (allowCreate) {
    router.post("/", createBuilding);
  } else {
    router.post("/", (_req, res) => {
      res.status(403).json({
        success: false,
        error: "Building managers cannot create buildings",
        code: "MANAGER_CREATE_BUILDING_FORBIDDEN",
      });
    });
  }
  router.post(
    "/upload/:buildingId/image",
    companyDocumentsUpload,
    validateUploadedFileContent,
    uploadBuildingImage,
  );
  router.post(
    "/upload/:buildingId/gallery",
    companyDocumentsUpload,
    validateUploadedFileContent,
    uploadBuildingGallery,
  );
  router.get(`/${id}/report`, getBuildingReport);
  router.patch(`/${id}/toggle-status`, toggleBuildingStatus);
  router.get(`/${id}`, getBuildingById);
  router.put(`/${id}`, updateBuilding);
  router.delete(`/${id}`, deleteBuilding);

  return router;
}

/** Canonical `/api/v1/admin/buildings` routes */
export const buildingCoreRoutes = buildCoreRoutes(false);

/** Manager portal: same building APIs without POST create */
export const managerBuildingCoreRoutes = buildCoreRoutes(false, {
  allowCreate: false,
});

/** Legacy `/api/v1/admin/branches` routes (same handlers, `:branchId` param) */
export const branchCoreRoutes = buildCoreRoutes(true);

function buildUnitsRoutes(): Router {
  const router = Router({ mergeParams: true });
  router.get("/", listUnits);
  router.post("/bulk", createUnitsBulk);
  router.post("/", createUnit);
  router.get("/:unitId", getUnitById);
  router.put("/:unitId", updateUnit);
  router.delete("/:unitId", deleteUnit);
  return router;
}

export const buildingUnitsRoutes = buildUnitsRoutes();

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
