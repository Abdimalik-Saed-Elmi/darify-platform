import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { BuildingNotFoundError } from "@/business/core/building-role.service";
import { readBuildingBusinesses, type BuildingBusinessActor, type BuildingBusinesses, type BuildingBusinessesDeps } from "@/business/core/building-businesses";
import { recordIdPattern } from "@/utils/record-id";

/**
 * `GET /buildings/:buildingId/businesses` over HTTP (Brief 16 item 6; BRIEF-16-contracts.md section
 * 3.4). Core: this file imports no Module and no platform code. The three period readers and the
 * module-use reader are handed in by the composition root
 * (src/routes/nest/binders/building-businesses.ts), as the unit handover's ports are
 * (UnitHandoverController.ts).
 *
 * A read: no transaction and no audit row. A new endpoint: no existing response changes (ADR-018).
 */

const OBJECT_ID = recordIdPattern(/^[a-f0-9]{24}$/i);

/**
 * What a manager is given of a Building he manages: Property Management's periods, each its dates and how many Units. Real
 * Estate and Association Management are read by administrators only (MODULE_CATALOGUE's roles), so their readers are never
 * called for him; the landlord and the ids of the Units are left out, because the page does not show them.
 */
const forManager = ({ building, businesses }: BuildingBusinesses): BuildingBusinesses => ({
  building,
  businesses: businesses.map((b) => ({ ...b, periods: b.periods.map(({ id, effectiveFrom, effectiveTo, unitCount }) => ({ id, effectiveFrom, effectiveTo, unitCount })) })),
});

/** What the handler is handed: the read's own ports, and the check that refuses (and answers) a manager another Building. */
export type BuildingBusinessesPorts = BuildingBusinessesDeps & { refuseManager: (req: Request, res: Response, buildingId: string | undefined) => boolean };

export function makeBuildingBusinessesHandler(deps: BuildingBusinessesPorts) {
  return async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const { buildingId } = req.params;
      if (deps.refuseManager(req, res, buildingId)) return;
      if (typeof buildingId !== "string" || !OBJECT_ID.test(buildingId)) return res.status(404).json({ success: false, error: "Building not found", code: "BUILDING_NOT_FOUND" });
      const user = (req as Request & { user?: BuildingBusinessActor }).user;
      // The Company is the token's, never the path's or the body's.
      const actor: BuildingBusinessActor = { id: user?.id, role: user?.role, companyId };
      if (req.managerScope) {
        const pmOnly = { ...deps, sources: deps.sources.filter((s) => s.business === "pm") };
        return res.status(200).json({ success: true, data: forManager(await readBuildingBusinesses(prisma, pmOnly, { companyId, buildingId, actor })) });
      }
      const data = await readBuildingBusinesses(prisma, deps, { companyId, buildingId, actor });
      return res.status(200).json({ success: true, data });
    } catch (e) {
      if (e instanceof BuildingNotFoundError) return res.status(404).json({ success: false, error: e.message, code: "BUILDING_NOT_FOUND" });
      logger.error("Error reading the building's businesses:", e);
      return res.status(500).json({ success: false, error: "Failed to read the building's businesses", code: "INTERNAL_ERROR" });
    }
  };
}
