/*
 * M1a / M1c — THE ONE HARNESS SERVER, RUN TWICE: once on MongoDB, once on PostgreSQL.
 *
 * It mounts the APPLICATION'S OWN routers for the Company -> Building -> Unit aggregate, at the
 * paths src/index.ts and src/routes/admin/index.ts mount them:
 *
 *     app.use("/api/v1/admin", adminRoutes)
 *     adminRoutes.use("/buildings", buildingCoreRoutes)                       (admin/index.ts:197)
 *     adminRoutes.use("/buildings/:buildingId/units", buildingUnitsRoutes)    (admin/index.ts:198)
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
 */
import express, { type NextFunction, type Request, type Response } from "express";
import prisma from "@/lib/prisma";
import { buildingCoreRoutes, managerBuildingCoreRoutes } from "@/routes/admin/building/Building.Routes";
// m2-financial-manager's coverage-plant target: the router that lane mounts whole.
import financialRoutes from "@/routes/admin/financial/Financial.Routes";
import reportRoutes from "@/routes/admin/report/Report.Routes";
/*
 * M2 worker `m2-financial-manager`: THE HARNESS NOW BOOTS LIKE THE APPLICATION DOES.
 *
 * `src/index.ts:53` calls `registerBooksModulePorts()` before it serves anything - the composition
 * root for the books' module ports (P2-1, ADR-009), the one place that knows every module the books
 * hand work to. This harness did not call it, and the `m2-accounting` lane measured what that
 * costs: FOUR of its routes answered 500 on BOTH sides, which the comparator would have compared as
 * IDENTICAL ERRORS. In its own words, "without it the run would have looked like a pass on
 * identical errors." A missing registration is therefore not a smaller harness, it is a harness that
 * can manufacture agreement.
 *
 * It is idempotent, it is what the application does, and this lane re-proved M1c after adding it.
 * This lane has no route that answers 500 on both sides either before or after, so it did not
 * change this lane's verdict - which is the honest way to say that the fix was taken for
 * faithfulness and not because it moved a number here.
 */
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { identityLine, readLiveDatabaseIdentity, type LiveDatabaseIdentity } from "./live-database-identity";
import { mountLane } from "./lane-mounts";
import { enumerateRouteTable } from "../ab-comparator/route-table";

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
  // The composition root, exactly as src/index.ts:53 calls it, before anything is served.
  registerBooksModulePorts();
  log("books module ports registered (as src/index.ts:53 does): a route that reaches an unregistered port throws on BOTH sides and compares identical");

  // ---- the proof, before anything is served -------------------------------------------------
  let identity: LiveDatabaseIdentity;
  try {
    identity = await readLiveDatabaseIdentity(prisma as never);
  } catch (e) {
    log(`REFUSING TO SERVE: ${(e as Error).message}`);
    process.exit(2);
  }
  log(identityLine(identity, "live database identity"));
  if (identity.provider !== ASKED_FOR) {
    log(
      `REFUSING TO SERVE: SUKAAN_DB asked for ${ASKED_FOR} and the live connection answered ` +
        `${identity.provider}. The connection is the authority, not the variable.`,
    );
    process.exit(2);
  }

  const app = express();
  app.use(express.json());

  // ---- harness authentication (declared harness) --------------------------------------------
  app.use((req: Request, _res: Response, next: NextFunction) => {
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
  });

  // ---- one line per request, proving which database THAT request read -----------------------
  app.use((req: Request, res: Response, next: NextFunction) => {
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
  });

  // ---- the application's own routers, at the application's own paths -------------------------
  mountLane(app, LANE);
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
     * M2: the plant has to go on a router THIS LANE MOUNTS, or it registers on an unmounted Router
     * instance and the enumeration never sees it - a coverage plant that cannot redden. `/buildings`
     * is a mount of both lanes, under a different prefix and a different Router object each.
     */
    /*
     * M2 worker `m2-financial-manager`: the ternary above said "m1c or else the manager BUILDING
     * router", which was true while there were two lanes. This lane does not mount
     * `managerBuildingCoreRoutes` at all, so the plant would have registered on an UNMOUNTED Router
     * object: the enumeration would never see it, the coverage judgement would pass, and a coverage
     * plant that cannot redden proves the converse of the sentence it exists for. The target is
     * therefore chosen per lane, by name, and an unknown lane refuses rather than planting nowhere.
     */
    const PLANT_TARGETS: Record<string, { router: typeof buildingCoreRoutes; prefix: string; path: string }> = {
      // M1c's and m2-core-manager's targets and paths are UNCHANGED, character for character.
      m1c: { router: buildingCoreRoutes, prefix: "/api/v1/admin/buildings", path: "/:buildingId/planted-n-plus-one" },
      "m2-core-manager": { router: managerBuildingCoreRoutes, prefix: "/api/v1/manager/buildings", path: "/:buildingId/planted-n-plus-one" },
      // This lane mounts `financialRoutes` whole, so the plant goes on that router: a GET of the
      // same group, which is the kind of route the sweep is supposed to catch.
      "m2-financial-manager": { router: financialRoutes, prefix: "/api/v1/manager/financial", path: "/accounts/:accountId/planted-n-plus-one" },
      // m2-reports-manager mounts `reportRoutes` whole, so its plant is an N+1th GET on that router.
      "m2-reports-manager": { router: reportRoutes, prefix: "/api/v1/manager/reports", path: "/:buildingId/planted-n-plus-one" },
    };
    const plant = PLANT_TARGETS[LANE];
    if (!plant) {
      log(`REFUSING TO SERVE: HARNESS_PLANT_ROUTE=1 but lane ${LANE} declares no plant target, so the plant would register on an unmounted router and could not redden.`);
      process.exit(2);
    }
    plant.router.get(plant.path, async (req: Request, res: Response) => {
      const count = await prisma.unit.count({ where: { buildingId: req.params.buildingId, isDeleted: false } });
      res.status(200).json({ success: true, data: { plantedRoute: true, units: count } });
    });
    log(`COVERAGE PLANT ACTIVE: GET ${plant.prefix}${plant.path} is registered`);
  }

  // ---- the harness's own endpoints, excluded from the compared route table -------------------
  app.get("/__harness/identity", async (_req: Request, res: Response) => {
    try {
      res.status(200).json(await readLiveDatabaseIdentity(prisma as never));
    } catch (e) {
      res.status(503).json({ error: (e as Error).message });
    }
  });
  app.get("/__harness/route-table", (_req: Request, res: Response) => {
    res.status(200).json({ routes: enumerateRouteTable(app) });
  });

  const server = app.listen(PORT, () => {
    const table = enumerateRouteTable(app);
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
