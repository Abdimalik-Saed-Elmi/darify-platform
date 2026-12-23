/**
 * ADR-060: THE ROUTES THE SIX LANES OF THE STACK CHANGE HAVE MOVED TO NESTJS, WRITTEN BY HAND.
 *
 * Three tests hold the whole list of routes NestJS serves, each in its own spelling: gateway-fall-through.test.ts (the
 * gateway registers only the routes handed over), gateway-read-sweep.test.ts (the reads NestJS serves) and
 * src/routes/admin/pm-routes-characterisation.test.ts (the routes gone from the legacy admin router). Each keeps its own
 * list of the routes moved before ADR-060 and adds these. A lane writes its routes in its own file here, so two lanes
 * never edit the same lines; nothing is derived from the binders, so a route cannot be served without being written twice.
 *
 * A route is "METHOD /api/v1/<mount>/<path>", as scripts/m2/route-inventory.json writes it.
 */
import { LANE_1_MOVED } from "./lane-1";
import { LANE_2_MOVED } from "./lane-2";
import { LANE_3_MOVED } from "./lane-3";
import { LANE_4_MOVED } from "./lane-4";
import { LANE_5_MOVED } from "./lane-5";
import { LANE_6_MOVED } from "./lane-6";

export const MOVED_BY_LANES: readonly string[] = [...LANE_1_MOVED, ...LANE_2_MOVED, ...LANE_3_MOVED, ...LANE_4_MOVED, ...LANE_5_MOVED, ...LANE_6_MOVED];

/** As the gateway's router stack names a route: "get /api/v1/admin/inventory/items". */
export const movedAsStackRoutes = (): string[] =>
  MOVED_BY_LANES.map((r) => {
    const [method, path] = r.split(" ");
    return `${method.toLowerCase()} ${path}`;
  });

/** The paths of the reads: "/api/v1/admin/inventory/items". */
export const movedReadPaths = (): string[] => MOVED_BY_LANES.filter((r) => r.startsWith("GET ")).map((r) => r.slice(4));

/** As the legacy admin router named a route: "GET /inventory/items". */
export const movedAdminRoutes = (): string[] => MOVED_BY_LANES.filter((r) => r.includes(" /api/v1/admin/")).map((r) => r.replace(" /api/v1/admin/", " /"));
