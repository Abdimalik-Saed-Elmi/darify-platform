import { Router } from "express";
import { registerCompanyCountryReader } from "@/business/core/address/company-country-port";
import { readCompanyCountry } from "@/platform/company-country";
import {
  getAllBuildings,
  getBuildingById,
  getBuildingLocation,
  getBuildingReport,
} from "@/controller/admin/building/BuildingController";

// ----- brief 17 -----
// Core cannot read the Company, so its country (the building pin's default, R10-C3) is handed in here.
registerCompanyCountryReader(readCompanyCountry);
// ----- end brief 17 -----

function buildCoreRoutes(useBranchId: boolean): Router {
  const router = Router();
  const id = useBranchId ? ":branchId" : ":buildingId";

  router.get("/", getAllBuildings);
  // #109: POST / left the canonical /buildings router and the manager router (its inline 403 stub) for NestJS
  // (src/business/core/building, wired in src/routes/nest/ported-routes.ts); on the legacy /branches alias it is
  // RETIRED by the owner's ruling of 6 Dec - the ownerless registration door - and nothing serves it.
  // #107: POST /upload/:buildingId/image and /gallery left all three routers this factory builds for NestJS
  // (src/business/core/building), with the route's own multer and content check (src/routes/nest/ported-routes.ts).
  router.get(`/${id}/report`, getBuildingReport);
  // brief 17: the map pin read (R10-C5); the canonical and manager routers only, not the legacy /branches alias.
  if (!useBranchId) router.get(`/${id}/location`, getBuildingLocation);
  // #107: PATCH /:id/toggle-status left all three routers this factory builds for NestJS
  // (src/business/core/building, wired in src/routes/nest/ported-routes.ts).
  router.get(`/${id}`, getBuildingById);
  // #107: PUT /:id left all three routers this factory builds for NestJS (src/business/core/building).
  // #107: DELETE /:id left all three routers this factory builds for NestJS (src/business/core/building).

  return router;
}

/** Canonical `/api/v1/admin/buildings` routes */
export const buildingCoreRoutes = buildCoreRoutes(false);

/** Manager portal: the same building reads (#109: its POST create stub is NestJS's) */
export const managerBuildingCoreRoutes = buildCoreRoutes(false);

/** Legacy `/api/v1/admin/branches` routes (same handlers, `:branchId` param) */
export const branchCoreRoutes = buildCoreRoutes(true);

// #108: the units router (buildUnitsRoutes, mounted at /admin/buildings/:buildingId/units, /admin/branches/:branchId/units
// and /manager/buildings/:buildingId/units) is deleted - every unit route is served by NestJS (src/business/core/unit).
