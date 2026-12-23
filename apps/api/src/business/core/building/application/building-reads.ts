/**
 * THE BUILDING READS ON NESTJS (ADR-060): the port the reads' controller is given.
 *
 * The five handlers are the functions the Express routers called, UNCHANGED and where they were: getAllBuildings,
 * getBuildingById, getBuildingReport and getBuildingLocation (src/controller/admin/building/BuildingController.ts) and the "Businesses" read makeBuildingBusinessesHandler builds over the
 * composition root's readers (src/routes/nest/binders/building-businesses.ts). Each reads the request and writes the
 * response itself, so every check runs in the same order with the same answers.
 *
 * The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chains in
 * front of each route are the composition root's (src/routes/nest/binders/property.ts). The request and response are the
 * Express objects Nest hands the controller (`@Req()`, `@Res()`); this layer names no package, so their types are opaque.
 */
export const BUILDING_READ_HANDLERS = Symbol("BUILDING_READ_HANDLERS");

export type BuildingReadHandler = (req: never, res: never) => Promise<unknown>;

export interface BuildingReadHandlers {
  getAllBuildings: BuildingReadHandler;
  getBuildingById: BuildingReadHandler;
  getBuildingLocation: BuildingReadHandler;
  getBuildingReport: BuildingReadHandler;
  getBuildingBusinesses: BuildingReadHandler;
}
