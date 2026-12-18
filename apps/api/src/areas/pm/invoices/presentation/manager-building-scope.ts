import type { Request, Response } from "express";
import type { BuildingScope } from "../application/invoice-register";

/**
 * #222: denyIfManagerBuildingDenied and applyManagerBuildingId (src/utils/manager-scope.ts), the two the Express
 * invoice handlers called, with their answers key for key. They read only the scope requireManagerScope left on the
 * request. That file itself reaches the Prisma client, which presentation may not (ADR-057), so they are restated
 * here, as pm's maintenance module restates them.
 */
export function denyIfManagerBuildingDenied(req: Request, res: Response, buildingId: string | null | undefined): boolean {
  const ids = req.managerScope?.buildingIds;
  if (!ids) return false;
  if (buildingId && ids.includes(buildingId)) return false;
  res.status(403).json({ success: false, error: "Building not in your assignments", code: "BUILDING_ACCESS_DENIED" });
  return true;
}

/** Writes the building filter on `scope`; false when the Building asked for is not the manager's (already answered 403). */
export function applyManagerBuildingId(req: Request, res: Response, scope: BuildingScope, requested?: string | null): boolean {
  const ids = req.managerScope?.buildingIds;
  if (requested) {
    if (denyIfManagerBuildingDenied(req, res, requested)) return false;
    scope.buildingId = requested;
  } else if (ids) {
    scope.buildingId = { in: ids };
  }
  return true;
}
