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
import { buildingCoreRoutes, buildingUnitsRoutes } from "@/routes/admin/building/Building.Routes";
import { identityLine, readLiveDatabaseIdentity, type LiveDatabaseIdentity } from "./live-database-identity";
import { enumerateRouteTable } from "../ab-comparator/route-table";

const PORT = Number(process.env.HARNESS_PORT || 4601);
const ASKED_FOR = (process.env.SUKAAN_DB || "mongo").toLowerCase() === "postgres" ? "postgresql" : "mongodb";
const COMPANY_ID = process.env.HARNESS_COMPANY_ID || "";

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
    (req as Request & { user?: unknown }).user = {
      id: "harness-user",
      email: "harness@example.invalid",
      name: "Harness",
      role: "ADMIN",
      companyId,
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
  /*
   * HARNESS_MOUNTS selects a GROUP OF READ ROUTES, and the default is M1c's two mounts, unchanged.
   *
   * M2 runs one worker per group of read routes, and each group needs its own routers mounted. The
   * mounts are SELECTED rather than added to, for a reason that is the comparator's and not a
   * matter of taste: the comparator fails a run in which a served GET route was reached by no
   * request plan. Mounting a router another group owns would therefore redden this group's run,
   * correctly, by naming routes it has no plans for. So M1c's set stays exactly M1c's set.
   *
   * The other sets' routers are required LAZILY, inside the branch: a top-level import of thirteen
   * more route modules would change the module list M1c's run executes at load, and M1c's pass is
   * the thing this file must not move.
   */
  const MOUNTS = (process.env.HARNESS_MOUNTS || "m1c").toLowerCase();
  if (MOUNTS === "m1c") {
    app.use("/api/v1/admin/buildings", buildingCoreRoutes);
    app.use("/api/v1/admin/buildings/:buildingId/units", buildingUnitsRoutes);
  } else if (MOUNTS === "m2-core-admin") {
    mountCoreAdmin(app);
  } else {
    log(`REFUSING TO SERVE: HARNESS_MOUNTS=${MOUNTS} names no mount set. The known sets are m1c and m2-core-admin.`);
    process.exit(2);
  }

  /*
   * THE COVERAGE PLANT (HARNESS_PLANT_ROUTE=1). A completeness claim is a measurement, so the
   * comparator's claim "every read route on this aggregate was compared" has to be able to fail.
   * This adds an N+1th GET registration to the aggregate's own mount. The comparator enumerates
   * the route table from this server, finds a route it has no request plan for, and must fail the
   * run by name. It is off unless asked for, and it is a read of the same aggregate so that it is
   * the kind of route the sweep is supposed to catch.
   */
  if (process.env.HARNESS_PLANT_ROUTE === "1") {
    buildingCoreRoutes.get("/:buildingId/planted-n-plus-one", async (req: Request, res: Response) => {
      const count = await prisma.unit.count({ where: { buildingId: req.params.buildingId, isDeleted: false } });
      res.status(200).json({ success: true, data: { plantedRoute: true, units: count } });
    });
    log("COVERAGE PLANT ACTIVE: GET /api/v1/admin/buildings/:buildingId/planted-n-plus-one is registered");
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

/*
 * ---------------------------------------------------------------------------------------------
 * M2, GROUP SET `m2-core-admin`: the 34 read routes of admin/buildings, admin/units,
 * global/company, admin/owners, global/companies and admin/units-of-measure.
 *
 * Every mount below is the path src/routes/admin/index.ts or src/routes/global/index.ts mounts
 * that same router at, IN THE SAME ORDER, because Express matches in registration order and the
 * application mounts the specific `/units/:unitId/...` paths BEFORE the generic `/units`. Serving
 * them in another order would be serving a different application.
 *
 * WHAT IS NOT MOUNTED, and why the list is short rather than generous: `/branches/:branchId/units`
 * and `/branches/:branchId/maintenance-requests` are legacy aliases onto two of these same
 * routers, and `/pm/buildings/:buildingId` sits beside them. They belong to other groups, and
 * mounting them here would add served GET routes this group has no request plans for, which the
 * comparator fails the run for - correctly.
 *
 * THE ONE DECLARED DEVIATION. `global/company`'s seven reads are not a router: src/routes/global/
 * index.ts registers them directly on `globalRoutes` with twelve writes and the rest of the global
 * surface. Mounting `globalRoutes` whole would serve every global read in the system. So those
 * seven are composed here onto a router of their own, from THE APPLICATION'S OWN CONTROLLER
 * FUNCTIONS at THE APPLICATION'S OWN PATHS - the handlers, the services and the queries under them
 * are the real ones, and only the `router.get` lines are the harness's. It is written down here
 * because it is the one place this harness does not mount a router the application mounts.
 * ---------------------------------------------------------------------------------------------
 */
function mountCoreAdmin(app: express.Express): void {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const req = (m: string) => require(m);
  const { buildingCoreRoutes: core, buildingUnitsRoutes: units, buildingMaintenanceRoutes: maintenance } = req("@/routes/admin/building/Building.Routes");
  const buildingBusinesses = req("@/routes/admin/building/BuildingBusinesses.Routes").default;
  const unitCompany = req("@/routes/admin/unit/UnitCompany.Routes").default;
  const ownershipUnderUnit = req("@/routes/admin/unit/OwnershipUnderUnit.Routes").default;
  const { unitHistoryRoutes } = req("@/routes/admin/unit/UnitHandover.Routes");
  const { assignmentRouter, feeSettingsRouter } = req("@/routes/admin/owner/UnitOwnerExtras.Routes");
  const leaseUnderUnit = req("@/routes/admin/lease/LeaseUnderUnit.Routes").default;
  const reservationUnderUnit = req("@/routes/admin/lease/ReservationUnderUnit.Routes").default;
  const owners = req("@/routes/admin/owner/Owner.Routes").default;
  const unitsOfMeasure = req("@/routes/admin/inventory/UnitsOfMeasure.Routes").default;
  const billing = req("@/routes/global/billingRoutes").default;
  const { requirePmForWrites } = req("@/areas/platform/access/pm-write-gate");

  // --- admin/units: the specific paths first, exactly as admin/index.ts:148-182 does -----------
  app.use("/api/v1/admin/units/:unitId/leases", requirePmForWrites("/units/:unitId/leases"), leaseUnderUnit);
  app.use("/api/v1/admin/units/:unitId/reservations", requirePmForWrites("/units/:unitId/reservations"), reservationUnderUnit);
  app.use("/api/v1/admin/units/:unitId/ownerships", ownershipUnderUnit);
  app.use("/api/v1/admin/units/:unitId/history", unitHistoryRoutes);
  app.use("/api/v1/admin/units/:unitId/assignment", requirePmForWrites("/units/:unitId/assignment"), assignmentRouter);
  app.use("/api/v1/admin/units/:unitId/fee-settings", requirePmForWrites("/units/:unitId/fee-settings"), feeSettingsRouter);
  app.use("/api/v1/admin/units", unitCompany);

  // --- admin/owners, admin/units-of-measure ----------------------------------------------------
  app.use("/api/v1/admin/owners", owners);
  app.use("/api/v1/admin/units-of-measure", unitsOfMeasure);

  // --- admin/buildings: businesses before the canonical mount, as admin/index.ts:190-201 -------
  app.use("/api/v1/admin/buildings/:buildingId/businesses", buildingBusinesses);
  app.use("/api/v1/admin/buildings", core);
  app.use("/api/v1/admin/buildings/:buildingId/units", units);
  app.use(
    "/api/v1/admin/buildings/:buildingId/maintenance-requests",
    requirePmForWrites("/buildings/:buildingId/maintenance-requests"),
    maintenance,
  );

  // --- global/companies: the platform billing router, at global/index.ts:92's path -------------
  app.use("/api/v1/global/companies", billing);

  // --- global/company: the declared deviation, composed from the application's own handlers ----
  const companyController = req("@/controller/global/company/CompanyController");
  const { getCompanyTimeZoneOptions } = req("@/controller/admin/setting/CompanyProfileController");
  const globalCompany = express.Router();
  globalCompany.get("/company/timezones", getCompanyTimeZoneOptions); // global/index.ts:56
  globalCompany.get("/company/get", companyController.getAllCompanies); // :57
  globalCompany.get("/company/get-by-id/:id", companyController.getCompanyById); // :58
  globalCompany.get("/company/report/:id", companyController.getCompanyReport); // :64
  globalCompany.get("/company/analytics/:id", companyController.getCompanyAnalytics); // :65
  globalCompany.get("/company/analytics", companyController.getAllCompaniesAnalytics); // :66
  globalCompany.get("/company/branches/:id", companyController.getCompanyBranches); // :67
  app.use("/api/v1/global", globalCompany);
}

void main();
