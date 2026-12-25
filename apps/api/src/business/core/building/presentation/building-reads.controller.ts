import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { buildingListQuerySchema } from "@/validation/admin/building/BuildingValidation";
import { BUILDING_READ_HANDLERS, type BuildingReadHandlers } from "../application/building-reads";
import { BRANCH_REPORTS_ROUTE, BRANCH_REPORTS_SUMMARY_ROUTE, BUILDING_BUSINESSES_ROUTES, BUILDING_BY_ID_ROUTES, BUILDING_LOCATION_ROUTES, BUILDING_REPORT_ROUTES, BUILDINGS_ROUTES } from "./building.routes";

/**
 * THE BUILDING READS ON NESTJS (ADR-060): the GETs Building.Routes.ts served on /admin/buildings, /manager/buildings and
 * the legacy /admin/branches alias (`:branchId`, with BranchReport.Routes.ts's two more names for the report), and
 * BuildingBusinesses.Routes.ts's. Each answers through the handler its Express router called
 * (../application/building-reads.ts).
 */
@Controller()
export class BuildingReadsController {
  constructor(@Inject(BUILDING_READ_HANDLERS) private readonly handlers: BuildingReadHandlers) {}

  /** GET /buildings (getAllBuildings). */
  @Input({ query: buildingListQuerySchema })
  @Get([BUILDINGS_ROUTES.admin, BUILDINGS_ROUTES.manager, BUILDINGS_ROUTES.branches])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAllBuildings(req as never, res as never);
  }

  /** GET /buildings/:buildingId/report (getBuildingReport). */
  @Get([BUILDING_REPORT_ROUTES.admin, BUILDING_REPORT_ROUTES.manager, BUILDING_REPORT_ROUTES.branches, BRANCH_REPORTS_ROUTE, BRANCH_REPORTS_SUMMARY_ROUTE])
  report(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getBuildingReport(req as never, res as never);
  }

  /** GET /buildings/:buildingId/location (getBuildingLocation): the country, the map pin and the default country. */
  @Get([BUILDING_LOCATION_ROUTES.admin, BUILDING_LOCATION_ROUTES.manager])
  location(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getBuildingLocation(req as never, res as never);
  }

  /** GET /buildings/:buildingId/businesses: the three businesses' periods on the Building; to a manager, Property Management's alone. */
  @Get([BUILDING_BUSINESSES_ROUTES.admin, BUILDING_BUSINESSES_ROUTES.manager])
  businesses(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getBuildingBusinesses(req as never, res as never);
  }

  /** GET /buildings/:buildingId (getBuildingById). */
  @Get([BUILDING_BY_ID_ROUTES.admin, BUILDING_BY_ID_ROUTES.manager, BUILDING_BY_ID_ROUTES.branches])
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getBuildingById(req as never, res as never);
  }
}
