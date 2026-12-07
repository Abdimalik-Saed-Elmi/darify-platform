import { Router } from "express";
import { registerCompanyCountryReader } from "@/areas/core/address/company-country-port";
import { readCompanyCountry } from "@/areas/platform/company-country";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import {
  createBuilding,
  getAllBuildings,
  getBuildingById,
  getBuildingLocation,
  getBuildingReport,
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

// ----- brief 17 -----
// Core cannot read the Company, so its country (the building pin's default, R10-C3) is handed in here.
registerCompanyCountryReader(readCompanyCountry);
// ----- end brief 17 -----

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
  // brief 17: the map pin read (R10-C5); the canonical and manager routers only, not the legacy /branches alias.
  if (!useBranchId) router.get(`/${id}/location`, getBuildingLocation);
  // #107: PATCH /:id/toggle-status left all three routers this factory builds for NestJS
  // (src/areas/core/building, wired in src/routes/nest/ported-routes.ts).
  router.get(`/${id}`, getBuildingById);
  // #107: PUT /:id left all three routers this factory builds for NestJS (src/areas/core/building).
  // #107: DELETE /:id left all three routers this factory builds for NestJS (src/areas/core/building).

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
