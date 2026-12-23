import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { BuildingNotFoundError } from "@/business/core/building-role.service";
import { readBuildingBusinesses, type BuildingBusinessActor, type BuildingBusinessesDeps } from "@/business/core/building-businesses";
import { recordIdPattern } from "@/utils/record-id";

/**
 * `GET /buildings/:buildingId/businesses` over HTTP (Brief 16 item 6; BRIEF-16-contracts.md section
 * 3.4). Core: this file imports no Module and no platform code. The three period readers and the
 * module-use reader are handed in by the composition root
 * (src/routes/admin/building/BuildingBusinesses.Routes.ts), as the unit handover's ports are
 * (UnitHandoverController.ts).
 *
 * A read: no transaction and no audit row. A new endpoint: no existing response changes (ADR-018).
 */

const OBJECT_ID = recordIdPattern(/^[a-f0-9]{24}$/i);

export function makeBuildingBusinessesHandler(deps: BuildingBusinessesDeps) {
  return async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const { buildingId } = req.params;
      if (typeof buildingId !== "string" || !OBJECT_ID.test(buildingId)) return res.status(404).json({ success: false, error: "Building not found", code: "BUILDING_NOT_FOUND" });
      const user = (req as Request & { user?: BuildingBusinessActor }).user;
      // The Company is the token's, never the path's or the body's.
      const actor: BuildingBusinessActor = { id: user?.id, role: user?.role, companyId };
      const data = await readBuildingBusinesses(prisma, deps, { companyId, buildingId, actor });
      return res.status(200).json({ success: true, data });
    } catch (e) {
      if (e instanceof BuildingNotFoundError) return res.status(404).json({ success: false, error: e.message, code: "BUILDING_NOT_FOUND" });
      logger.error("Error reading the building's businesses:", e);
      return res.status(500).json({ success: false, error: "Failed to read the building's businesses", code: "INTERNAL_ERROR" });
    }
  };
}
