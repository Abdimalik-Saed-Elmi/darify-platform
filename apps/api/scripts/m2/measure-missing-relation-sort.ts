/*
 * Ticket 68: WHERE A MISSING TO-ONE RELATION SORTS, measured on BOTH directions, BOTH arms,
 * and EVERY ORDERBY SHAPE the four sites use - not assumed from ticket 63's scalar measurement.
 *
 * Run on the m2-tenancy-people lane copy (retake-tenancy-people.sh steps mongod..lane) WITH
 * scripts/m2/plant-building-less-unit.mjs applied between `source` and `lane` (the shared fixture
 * holds NO building-less Unit - ADR-028 allows one - so without the plant there is nothing to
 * measure), with that script's environment (AB_MONGO_URL, AB_POSTGRES_URL, M2_LANE_MONGO_URI):
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/measure-missing-relation-sort.ts
 *
 * What it measures, each for direction asc AND desc:
 *   M1  MongoDB, the application's client (generated @prisma/client, AB_MONGO_URL): the sites'
 *       own query - unit.findMany({ orderBy: [{ building: { name } }, { unitNumber: "asc" }] })
 *       (UnitAssignmentController.ts:388 / occupancy-vacancy.service.ts:73) - as a run-length
 *       pattern of MISSING-BUILDING / VALUE, with page 1 and page 2 at limit 5 (the lane asks
 *       for ?page=2&limit=5, so the page boundary is part of the measurement).
 *   M2  MongoDB, the raw driver on the same collection: $lookup of Building then the same sort,
 *       with a missing and an explicit-null buildingId told apart ($exists/$type), so "a missing
 *       relation sorts like the lowest value" is a measurement, not a premise.
 *   M3  MongoDB, a SCRATCH database on the lane mongod (t68_relprobe, dropped after): the lane
 *       copy's Unit/Building/Ownership/Lease cloned, plus one Ownership and one Lease POINTING AT
 *       the planted building-less Unit, so the two sites that sort THROUGH unit -
 *       OwnerProfileController.ts:269 ({ unit: { building: { name } } } on ownership) and
 *       bulk-invoice-generate.service.ts:289 (the same shape on lease) - are measured in their
 *       own shape through the generated client, not assumed to behave like the unit-level one.
 *   P1  PostgreSQL, the bare generated client WITHOUT the translation extension: the pre-ticket
 *       default this ticket corrects.
 *   P2  PostgreSQL, the application's client (src/lib/prisma.ts, SUKAAN_DB=postgres), extension
 *       applied: ticket 63's seam walks this orderBy and CANNOT reach the LEFT JOIN NULL, so P2
 *       must equal P1 - the hold was real, not a missed seam case.
 *   P3  The probe the ticket names ("an explicit nulls on the relation scalar WHERE PRISMA ALLOWS
 *       IT"): { building: { name: { sort, nulls } } } sent to the bare PostgreSQL client. The
 *       answer (accepted or rejected, with the engine's own message) is recorded, not assumed.
 *   P4  The fix: mongoMissingRelationOrder (src/lib/missing-relation-sort.ts) applied to P2's
 *       rows - the post-fetch repartition the four sites now run on their PostgreSQL arm.
 *
 * VERDICT (exit code; the JSON's `verdict` says the same): 0 = P4's pattern equals M1's on both
 * directions AND M3's two through-unit shapes place the missing relation exactly where
 * MONGO_MISSING_RELATION says; 1 = either does not (named); 2 = could not answer.
 */
import path from "path";
import { MongoClient, ObjectId } from "mongodb";
import { MONGO_MISSING_RELATION, mongoMissingRelationOrder } from "../../src/lib/missing-relation-sort";

type Row = { key: string; missing: boolean };
const runs = (rows: Row[]): string => {
  const out: string[] = [];
  let cur = "";
  let n = 0;
  for (const r of rows) {
    const t = r.missing ? "MISSING-BUILDING" : "VALUE";
    if (t === cur) n++;
    else {
      if (n) out.push(`${cur}x${n}`);
      cur = t;
      n = 1;
    }
  }
  if (n) out.push(`${cur}x${n}`);
  return out.join(" ");
};
const cannot = (m: string): never => {
  console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m }));
  process.exit(2);
};

const UNIT_ORDER = (d: "asc" | "desc") => [{ building: { name: d } }, { unitNumber: "asc" as const }];
const THROUGH_UNIT_ORDER = (d: "asc" | "desc") => [{ unit: { building: { name: d } } }, { unit: { unitNumber: "asc" as const } }];
const UNIT_SELECT = { id: true, unitNumber: true, buildingId: true, building: { select: { name: true } } } as const;

async function main() {
  const mongoUrl = process.env.AB_MONGO_URL ?? cannot("AB_MONGO_URL unset");
  const pgUrl = process.env.AB_POSTGRES_URL ?? cannot("AB_POSTGRES_URL unset");
  const laneUri = process.env.M2_LANE_MONGO_URI ?? cannot("M2_LANE_MONGO_URI unset");
  const dirs = ["asc", "desc"] as const;
  const report: Record<string, unknown> = {
    lane: "m2-tenancy-people",
    plant: "scripts/m2/plant-building-less-unit.mjs (unitNumber T68-NO-BUILDING, buildingId MISSING)",
    sites: [
      "UnitAssignmentController.ts:388 and occupancy-vacancy.service.ts:73 (unit shape, measured M1/M2/P1-P4)",
      "OwnerProfileController.ts:269 (ownership-through-unit shape, measured M3) and bulk-invoice-generate.service.ts:289 (lease-through-unit shape, measured M3)",
    ],
  };

  type UnitRow = { id: string; unitNumber: string; buildingId: string | null; building: { name: string } | null };
  const pattern = (rows: UnitRow[]) => runs(rows.map((r) => ({ key: r.id, missing: r.building === null })));

  // M1 - MongoDB through the generated client the application constructs on its MongoDB arm.
  const { PrismaClient: MongoPrisma } = require("@prisma/client");
  const mp = new MongoPrisma({ datasourceUrl: mongoUrl });
  const M1: Record<string, unknown> = {};
  const m1Pattern: Record<string, string> = {};
  for (const d of dirs) {
    const all: UnitRow[] = await mp.unit.findMany({ orderBy: UNIT_ORDER(d), select: UNIT_SELECT });
    const page1: { id: string; unitNumber: string }[] = await mp.unit.findMany({ orderBy: UNIT_ORDER(d), take: 5, select: { id: true, unitNumber: true } });
    const page2: { id: string; unitNumber: string }[] = await mp.unit.findMany({ orderBy: UNIT_ORDER(d), skip: 5, take: 5, select: { id: true, unitNumber: true } });
    m1Pattern[d] = pattern(all);
    M1[d] = {
      rows: all.length,
      pattern: m1Pattern[d],
      plantedPosition: all.findIndex((r) => r.building === null) + 1,
      page1_limit5: page1.map((r) => r.unitNumber),
      page2_limit5: page2.map((r) => r.unitNumber),
    };
  }
  await mp.$disconnect();
  report.M1_mongo_prisma_unit_shape = M1;

  // M2 + M3 - the raw driver, and the scratch database for the two through-unit shapes.
  const mc = new MongoClient(laneUri, { directConnection: true });
  await mc.connect();
  try {
    const dbName = new URL(mongoUrl).pathname.replace(/^\//, "");
    const db = mc.db(dbName);
    const col = db.collection("Unit");
    const M2: Record<string, unknown> = {
      missingBuildingId: await col.countDocuments({ buildingId: { $exists: false } }),
      explicitNullBuildingId: await col.countDocuments({ buildingId: { $type: "null" } }),
      withBuildingId: await col.countDocuments({ buildingId: { $type: "objectId" } }),
    };
    for (const d of dirs) {
      const rows = await col
        .aggregate([
          { $lookup: { from: "Building", localField: "buildingId", foreignField: "_id", as: "b" } },
          { $sort: { "b.name": d === "asc" ? 1 : -1, unitNumber: 1 } },
          { $project: { unitNumber: 1, b: 1 } },
        ])
        .toArray();
      M2[d] = runs(rows.map((r) => ({ key: String(r._id), missing: (r.b as unknown[]).length === 0 })));
    }
    report.M2_mongo_driver_lookup = M2;

    // M3 - the scratch database: the two THROUGH-UNIT shapes, through the generated client.
    const SCRATCH = "t68_relprobe";
    await mc.db(SCRATCH).dropDatabase();
    for (const c of ["Unit", "Building", "Ownership", "Lease"]) {
      const docs = await db.collection(c).find({}).toArray();
      if (docs.length) await mc.db(SCRATCH).collection(c).insertMany(docs);
    }
    const planted = await mc.db(SCRATCH).collection("Unit").findOne({ unitNumber: "T68-NO-BUILDING" });
    if (!planted) cannot("the scratch copy holds no planted building-less Unit - run the plant first");
    const cloneLink = async (c: string) => {
      const src = await mc.db(SCRATCH).collection(c).find({}).sort({ _id: 1 }).limit(1).next();
      if (!src) cannot(`the scratch copy holds no ${c} to clone`);
      const doc = { ...src, _id: new ObjectId(), unitId: planted._id };
      await mc.db(SCRATCH).collection(c).insertOne(doc);
      return String(doc._id);
    };
    const scratchOwnershipId = await cloneLink("Ownership");
    const scratchLeaseId = await cloneLink("Lease");
    const scratchUrl = `${laneUri.replace(/\/$/, "")}/${SCRATCH}?replicaSet=${process.env.M2_LANE_REPLSET ?? "m2ten"}`;
    const sp = new MongoPrisma({ datasourceUrl: scratchUrl });
    const M3: Record<string, unknown> = { scratchDb: SCRATCH, plantedOwnershipId: scratchOwnershipId, plantedLeaseId: scratchLeaseId };
    const m3Placement: Record<string, string> = {};
    for (const model of ["ownership", "lease"] as const) {
      const placement: Record<string, unknown> = {};
      for (const d of dirs) {
        const all: { id: string; unit: { unitNumber: string; building: { name: string } | null } }[] = await (sp as any)[model].findMany({
          orderBy: THROUGH_UNIT_ORDER(d),
          select: { id: true, unit: { select: { unitNumber: true, building: { select: { name: true } } } } },
        });
        const p = runs(all.map((r) => ({ key: r.id, missing: r.unit.building === null })));
        const idx = all.findIndex((r) => r.unit.building === null);
        m3Placement[`${model}:${d}`] = idx === 0 ? "first" : idx === all.length - 1 ? "last" : `position ${idx + 1} of ${all.length}`;
        placement[d] = { rows: all.length, pattern: p, missingRelationPlaced: m3Placement[`${model}:${d}`] };
      }
      M3[`${model}_through_unit`] = placement;
    }
    await sp.$disconnect();
    await mc.db(SCRATCH).dropDatabase();
    report.M3_mongo_scratch_through_unit_shapes = M3;
    report.m3Mismatches = (["ownership", "lease"] as const).flatMap((model) =>
      dirs
        .filter((d) => m3Placement[`${model}:${d}`] !== MONGO_MISSING_RELATION[d])
        .map((d) => `${model}:${d}: placed ${m3Placement[`${model}:${d}`]}, MONGO_MISSING_RELATION says ${MONGO_MISSING_RELATION[d]}`),
    );
  } finally {
    await mc.close();
  }

  // P1 - PostgreSQL, the bare generated client, NO extension: the default the four sites suffered.
  const pgMod = require(path.join(__dirname, "..", "..", "node_modules", ".prisma", "client-postgres"));
  const bare = new pgMod.PrismaClient({ datasourceUrl: pgUrl });
  const P1: Record<string, unknown> = {};
  for (const d of dirs) {
    const all: UnitRow[] = await bare.unit.findMany({ orderBy: UNIT_ORDER(d), select: UNIT_SELECT });
    const page1: { unitNumber: string }[] = await bare.unit.findMany({ orderBy: UNIT_ORDER(d), take: 5, select: { unitNumber: true } });
    P1[d] = {
      rows: all.length,
      pattern: pattern(all),
      plantedPosition: all.findIndex((r) => r.building === null) + 1,
      page1_limit5: page1.map((r) => r.unitNumber),
    };
  }

  // P3 - `nulls` on the relation scalar, recorded as Prisma answers it, not as the types suggest.
  const P3: Record<string, unknown> = {};
  for (const d of dirs) {
    try {
      const rows: { unitNumber: string }[] = await bare.unit.findMany({
        orderBy: [{ building: { name: { sort: d, nulls: MONGO_MISSING_RELATION[d] } } }, { unitNumber: "asc" }],
        select: { unitNumber: true },
        take: 3,
      });
      P3[d] = { accepted: true, first3: rows.map((r) => r.unitNumber) };
    } catch (e) {
      const err = e as Error & { name?: string };
      P3[d] = { accepted: false, error: err?.name ?? "Error", message: String(err?.message ?? err).split("\n").slice(-6).join("\n").trim() };
    }
  }
  await bare.$disconnect();
  report.P1_postgres_bare_default = P1;
  report.P3_nulls_on_relation_scalar_probe = P3;

  // P2 - the application's client (the ticket 63 extension applied): the seam cannot reach this.
  process.env.SUKAAN_DB = "postgres";
  process.env.DATABASE_URL_POSTGRES = pgUrl;
  const app = (await import("../../src/lib/prisma")).default as unknown as typeof bare;
  const P2: Record<string, unknown> = {};
  const p4Pattern: Record<string, string> = {};
  for (const d of dirs) {
    const all: UnitRow[] = await app.unit.findMany({ orderBy: UNIT_ORDER(d), select: UNIT_SELECT });
    // P4 - the fix the four sites now run on this arm: the stable post-fetch repartition.
    const fixed = mongoMissingRelationOrder(all, (r) => r.building === null, d);
    p4Pattern[d] = pattern(fixed);
    P2[d] = { rows: all.length, pattern: pattern(all) };
  }
  await app.$disconnect();
  report.P2_postgres_app_client = P2;
  report.P4_fix_applied_to_P2 = Object.fromEntries(dirs.map((d) => [d, { pattern: p4Pattern[d] }]));

  const mismatches = dirs.filter((d) => m1Pattern[d] !== p4Pattern[d]);
  report.mismatches = mismatches.map((d) => `${d}: mongo ${m1Pattern[d]} vs fixed postgres ${p4Pattern[d]}`);
  const m3Bad = report.m3Mismatches as string[];
  report.verdict = mismatches.length === 0 && m3Bad.length === 0 ? "PASS" : "FAIL";
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.verdict === "PASS" ? 0 : 1);
}

main().catch((e) => cannot(String((e as Error)?.stack ?? e)));
