/*
 * M1a / M1c — THE ONE HARNESS SERVER, RUN TWICE: once on MongoDB, once on PostgreSQL.
 *
 * It mounts the APPLICATION'S OWN routers for the Company -> Building -> Unit aggregate, at the
 * paths src/index.ts and src/routes/admin/index.ts mount them:
 *
 *     app.use("/api/v1/admin", adminRoutes)
 *     adminRoutes.use("/buildings", buildingCoreRoutes)                       (admin/index.ts:197)
 *     adminRoutes.use("/buildings/:buildingId/units", buildingUnitsRoutes)    (admin/index.ts:198; NestJS since #108)
 *
 * so the handlers, the validation and the services under them are the real ones. ONE handler set
 * serves both sides; the only thing that differs between the two runs is which client
 * src/lib/prisma.ts constructed, i.e. which DATABASE. That is what makes M1c's claim - "these two
 * answer the same" - a claim about databases rather than about two pieces of code.
 *
 * What is harness, declared as such:
 *   - the authentication: the real app authenticates a JWT and hydrates req.user from the database.
 *     Here one middleware sets req.user from a header. Nothing else about the request changes.
 *   - `/__harness/*`: this server's own endpoints (its proven database identity, its route table).
 *     They are excluded from the compared route table by an exact prefix, declared in route-table.ts.
 *
 * WHICH DATABASE IT READ is not taken from SUKAAN_DB. SUKAAN_DB is the REQUEST; the answer is read
 * back out of the live connection (live-database-identity.ts) and the two are checked against each
 * other at boot. A mismatch refuses to serve, because a side that is not the side it says it is
 * would make every comparison below it meaningless.
 *
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=... \
 *     ts-node -r tsconfig-paths/register --transpile-only scripts/postgres-boot/serve-aggregate.ts
 *
 * Environment: SUKAAN_DB (mongo|postgres), DATABASE_URL or DATABASE_URL_POSTGRES, HARNESS_PORT,
 * HARNESS_COMPANY_ID (the company req.user carries), HARNESS_PLANT_ROUTE (the coverage plant).
 *
 * #121: WHICH CODE IS SERVING is measured too, the same way: `git rev-parse HEAD` and `git status` in
 * THIS FILE'S OWN TREE at boot (serving-tree.ts), stated in the boot log and in /__harness/identity
 * (`servingTree`), so every comparator report says which commit each arm served and whether its tree
 * was dirty. A tree git cannot read refuses to serve. And this file imports no router: the lane's
 * routers are loaded by lane-mounts.ts for that lane only, so deleting one lane's router file cannot
 * stop another lane from booting.
 */
import http from "http";
import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { createGateway } from "@/gateway/create-gateway";
import prisma from "@/lib/prisma";
import { identityLine, readLiveDatabaseIdentity, type LiveDatabaseIdentity } from "./live-database-identity";
import { mountLane } from "./lane-mounts";
import { measureServingTree, servingTreeLine, type ServingTree } from "./serving-tree";
import { enumerateRouteTable, type RouteRegistration } from "../ab-comparator/route-table";
import { registerHandover, type LegacyErrorHandler } from "@/gateway/handover";
import { createLegacyGlobalErrorHandler } from "@/legacy-global-error-handler";
import { PortedRoutesModule } from "@/routes/nest/ported-routes";
import { routeTableWithPorted } from "./ported-claims";

const PORT = Number(process.env.HARNESS_PORT || 4601);
const ASKED_FOR = (process.env.SUKAAN_DB || "mongo").toLowerCase() === "postgres" ? "postgresql" : "mongodb";
const COMPANY_ID = process.env.HARNESS_COMPANY_ID || "";
/*
 * M2: WHICH ROUTERS THIS SERVER MOUNTS (lane-mounts.ts). `m1c` is the default and is M1a/M1c's two
 * admin routers, unchanged, so a run that sets nothing is the run M1c has always made.
 */
const LANE = process.env.HARNESS_LANE || "m1c";
/*
 * M2: the rest of req.user, because a manager, an owner and a utility admin are scoped by more than
 * their company - a manager by his StaffAssignments, an owner by his Ownerships, a utility admin by
 * his membership. The real `authenticate` hydrates these from the database; here they come in on
 * headers so the comparator can hand each side ITS OWN resolved ids. THE DEFAULTS REPRODUCE M1c's
 * req.user EXACTLY ("harness-user", ADMIN, no buildingIds), and M1c's comparator sends none of these
 * headers, so the m1c lane is unmoved.
 */
const USER_ID = process.env.HARNESS_USER_ID || "harness-user";
const USER_ROLE = process.env.HARNESS_USER_ROLE || "ADMIN";

const log = (line: string) => console.log(`[harness:${ASKED_FOR}] ${line}`);

async function main() {
  // ---- the proof, before anything is served -------------------------------------------------
  let identity: LiveDatabaseIdentity;
  try {
    identity = await readLiveDatabaseIdentity(prisma as never);
  } catch (e) {
    log(`REFUSING TO SERVE: ${(e as Error).message}`);
    process.exit(2);
  }
  log(identityLine(identity, "live database identity"));
  let servingTree: ServingTree;
  try {
    servingTree = measureServingTree(__dirname);
  } catch (e) {
    log(`REFUSING TO SERVE: the serving tree's git commit could not be measured: ${(e as Error).message.split("\n")[0]}`);
    process.exit(2);
  }
  log(servingTreeLine(servingTree));
  if (identity.provider !== ASKED_FOR) {
    log(
      `REFUSING TO SERVE: SUKAAN_DB asked for ${ASKED_FOR} and the live connection answered ` +
        `${identity.provider}. The connection is the authority, not the variable.`,
    );
    process.exit(2);
  }

  const app = express();
  const jsonBody = express.json();
  app.use(jsonBody);

  // ---- harness authentication (declared harness) --------------------------------------------
  const harnessAuthenticate = (req: Request, _res: Response, next: NextFunction) => {
    const companyId = (req.header("x-harness-company-id") || COMPANY_ID) || undefined;
    /*
     * `x-harness-building-ids` is the manager's assigned Buildings, which the real `authenticate`
     * reads out of StaffAssignment (middlewares/auth.ts:154). Absent - which is every M1c request -
     * `buildingIds` is left off req.user entirely, exactly as before.
     */
    const rawBuildingIds = req.header("x-harness-building-ids");
    const buildingIds = rawBuildingIds
      ? rawBuildingIds.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;
    (req as Request & { user?: unknown }).user = {
      id: req.header("x-harness-user-id") || USER_ID,
      email: "harness@example.invalid",
      name: "Harness",
      role: req.header("x-harness-user-role") || USER_ROLE,
      companyId,
      ...(buildingIds ? { buildingIds } : {}),
    };
    next();
  };
  app.use(harnessAuthenticate);

  // ---- one line per request, proving which database THAT request read -----------------------
  const servedFromLine = (req: Request, res: Response, next: NextFunction) => {
    res.on("finish", () => {
      void readLiveDatabaseIdentity(prisma as never)
        .then((id) =>
          log(
            `${req.method} ${req.originalUrl} -> ${res.statusCode} | ` +
              identityLine(id, "served from"),
          ),
        )
        .catch((e) => log(`${req.method} ${req.originalUrl} -> ${res.statusCode} | DATABASE IDENTITY UNKNOWN: ${(e as Error).message}`));
    });
    next();
  };
  app.use(servedFromLine);

  /*
   * #134: THE ROUTES NESTJS SERVES, THROUGH THE PRODUCTION COMPOSITION ROOT. src/legacy-express-app.ts hands
   * PortedRoutesModule to the gateway against the app it builds (src/gateway/handover.ts); this hands the
   * SAME module against this harness's app, so a route that moved to NestJS is served here by the same
   * controller, service and guard chain as in production - on both sides, as a read moves with its writes.
   * Two inputs differ, each the substitution this harness already makes for the Express routers:
   *   - `front` is this harness's front (the JSON body parser, the header authentication, an address for
   *     each read and the served-from line), not the legacy app's (helmet, CORS, the rate limiter ...),
   *     which this harness has never mounted. The header authentication is in it because it stands before
   *     every route of the Express app above: a read that asks nobody to sign in but says who is
   *     (GET /auth/check) has the same req.user here;
   *   - `authenticate` is the header authentication above, not the JWT check.
   * Every other guard (requireWritableCompany, authorize / checkRole, requireManagerScope) is the module's
   * own. #104 (the #135 review): an error a Nest route lets escape is answered by THE LEGACY GLOBAL ERROR
   * HANDLER (src/legacy-global-error-handler.ts), the one production hands the gateway - not by Express's
   * default HTML handler - now that reads have moved. Its CORS whitelist is empty: this harness mounts no CORS.
   */
  /*
   * A route's own limiter (sign-in, the profile, the reservation link) comes with it from the composition root, and counts by
   * address. Every read here comes from this machine, so each is given an address of its own: how many reads a run makes, and
   * how soon after the run before it, decides no answer. A write keeps its address: an audit row holds it.
   */
  let reads = 0;
  const anAddressForEachRead = (req: Request, _res: Response, next: NextFunction) => {
    if (req.method === "GET") {
      reads = (reads + 1) % 0xffffff;
      req.headers["x-forwarded-for"] = `10.${reads >> 16}.${(reads >> 8) & 255}.${reads & 255}`;
    }
    next();
  };
  registerHandover(app, {
    modules: [PortedRoutesModule.register({ front: [jsonBody, harnessAuthenticate, anAddressForEachRead, servedFromLine], authenticate: harnessAuthenticate })],
    errorHandler: createLegacyGlobalErrorHandler([]) as unknown as LegacyErrorHandler,
  });

  // ---- the application's own routers, at the application's own paths -------------------------
  let portedClaims: readonly string[] = [];
  try {
    portedClaims = mountLane(app, LANE);
  } catch (e) {
    // #121: a lane whose routers are gone (a deleted module router) refuses BY NAME; no other lane loads them.
    log(`REFUSING TO SERVE: ${(e as Error).message}`);
    process.exit(2);
  }
  log(`lane: ${LANE}`);

  /*
   * THE COVERAGE PLANT (HARNESS_PLANT_ROUTE=1). A completeness claim is a measurement, so the
   * comparator's claim "every read route on this aggregate was compared" has to be able to fail.
   * This adds an N+1th GET registration to the aggregate's own mount. The comparator enumerates
   * the route table from this server, finds a route it has no request plan for, and must fail the
   * run by name. It is off unless asked for, and it is a read of the same aggregate so that it is
   * the kind of route the sweep is supposed to catch.
   */
  if (process.env.HARNESS_PLANT_ROUTE === "1") {
    /*
     * ADR-060: the plant goes on the app itself, under the lane's /buildings prefix. It went on the lane's
     * /buildings router while Express served one; NestJS serves every route of it now, and a plant on a
     * router no lane mounts would register where the enumeration never looks - a plant that cannot redden.
     */
    const prefix = LANE === "m1c" ? "/api/v1/admin/buildings" : "/api/v1/manager/buildings";
    app.get(`${prefix}/:buildingId/planted-n-plus-one`, async (req: Request, res: Response) => {
      const count = await prisma.unit.count({ where: { buildingId: req.params.buildingId, isDeleted: false } });
      res.status(200).json({ success: true, data: { plantedRoute: true, units: count } });
    });
    log(`COVERAGE PLANT ACTIVE: GET ${prefix}/:buildingId/planted-n-plus-one is registered`);
  }

  // ---- the harness's own endpoints, excluded from the compared route table -------------------
  app.get("/__harness/identity", async (_req: Request, res: Response) => {
    try {
      // #121: the database (read from the live connection now), the lane, and the serving tree (measured at boot).
      res.status(200).json({ ...(await readLiveDatabaseIdentity(prisma as never)), lane: LANE, servingTree });
    } catch (e) {
      res.status(503).json({ error: (e as Error).message });
    }
  });
  // #134: the lane's Express registrations plus the routes it claims NestJS serves (set once the gateway is built).
  let routeTable: RouteRegistration[] = [];
  app.get("/__harness/route-table", (_req: Request, res: Response) => {
    res.status(200).json({ routes: routeTable });
  });

  /*
   * P2-03: THE HARNESS SERVES THROUGH THE NESTJS GATEWAY, as src/index.ts does. Nest routes nothing, so
   * every request - the compared routes and `/__harness/*` alike - falls through to this Express app
   * unchanged. Before P2-03 this line was `app.listen(PORT, ...)`, i.e. http.createServer(app); the
   * gateway's handler now stands where `app` stood, and the boot line below says which one is serving,
   * read from the server itself rather than assumed.
   */
  const gateway = await createGateway(app);
  const gatewayHandler = gateway.getHttpAdapter().getInstance();
  // #134: what NestJS registered, read from the gateway's own router - never from a list.
  // Distinct METHOD + path: Express 5's router holds some of Nest's registrations twice over.
  const nestTable = [...new Map(enumerateRouteTable(gatewayHandler as never).map((r) => [`${r.method} ${r.path}`, r])).values()];
  try {
    routeTable = routeTableWithPorted(enumerateRouteTable(app as never), nestTable, portedClaims);
  } catch (e) {
    log(`REFUSING TO SERVE: ${(e as Error).message}`);
    process.exit(2);
  }
  log(
    `NESTJS SERVES ${nestTable.length} route(s) through src/routes/nest/ported-routes.ts: ${nestTable.map((r) => `${r.method} ${r.path}`).join(", ") || "none"}; ` +
      `this lane claims ${portedClaims.length}${portedClaims.length ? `: ${portedClaims.join(", ")}` : ""}`,
  );
  const server = http.createServer(gatewayHandler);
  server.listen(PORT, () => {
    const requestListener = server.listeners("request")[0];
    log(
      `GATEWAY: the request handler is ${requestListener === gatewayHandler ? "the NestJS gateway (legacy app as its fallback)" : requestListener === app ? "THE BARE EXPRESS APP" : "UNKNOWN"}; ` +
        `@nestjs/core ${require("@nestjs/core/package.json").version}`,
    );
    const table = routeTable;
    log(`route table: ${table.length} registrations, ${table.filter((r) => r.method === "GET").length} of them GET`);
    log(`LISTENING on http://127.0.0.1:${PORT}`);
  });
  const shut = () => {
    server.close(() => {
      void prisma.$disconnect().finally(() => process.exit(0));
    });
  };
  process.on("SIGINT", shut);
  process.on("SIGTERM", shut);
  process.on("message", (m) => {
    if (m === "shutdown") shut();
  });
}

void main();
