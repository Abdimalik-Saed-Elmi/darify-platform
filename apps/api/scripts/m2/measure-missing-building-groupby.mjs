#!/usr/bin/env node
/*
 * TICKET 69's SECOND DEFECT, measured where it lives (3 December 2026).
 *
 * The planted re-run of the m2-admin-reports lane found 20 undeclared differences on
 * GET /api/v1/admin/reports/occupancy - the occupancy SNAPSHOT, not the occupancy-vacancy report
 * ticket 68 fixed. With one building-less Unit in the fixture the MongoDB arm answers
 * totals.total = 48 and four building rows, the PostgreSQL arm 49 and five (the fifth is
 * `{ buildingId: null, buildingName: "-", total: 1 }`). src/services/report/occupancy.service.ts
 * INTENDS to include those Units: it groups by buildingId, skips the null group in the building
 * loop, and then adds one row per Property for `{ buildingId: null }` (ADR-028, its own comment).
 * So the PostgreSQL arm does what the file says and the MongoDB arm drops the Unit from the report.
 *
 * This script measures the primitive underneath, on both engines, against databases a planted lane
 * build left behind: `unit.groupBy({ by: ["buildingId"] })` and `unit.count({ where: { buildingId:
 * null } })`, beside the plain count. It names the arm that loses the Unit, and it needs no harness.
 *
 * Environment: M2_MEASURE_MONGO_URL (the compared MongoDB side) and M2_MEASURE_PG_URL (the compared
 * PostgreSQL side). Both arms are counted COMPANY-WIDE, with no company filter at all: the two sides
 * hold different company ids, so a filter would have to be resolved per side to compare like with
 * like, and the fixture is one company anyway. (An earlier header documented an M2_MEASURE_COMPANY_ID
 * this script never read - PR #59 review item 4.)
 *
 * Exit: 0 measured, 2 could not measure. THE SCRIPT MAKES NO VERDICT - it prints what each engine
 * answers; the difference is the finding.
 */
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const API_ROOT = path.resolve(new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), "..", "..");
const { PrismaClient: Mongo } = require(path.join(API_ROOT, "node_modules", "@prisma", "client"));
const { PrismaClient: Pg } = require(path.join(API_ROOT, "node_modules", ".prisma", "client-postgres"));

const cannot = (m) => { console.log(JSON.stringify({ verdict: "CANNOT-ANSWER", reason: m }, null, 2)); process.exit(2); };
const mongoUrl = process.env.M2_MEASURE_MONGO_URL || cannot("M2_MEASURE_MONGO_URL unset");
const pgUrl = process.env.M2_MEASURE_PG_URL || cannot("M2_MEASURE_PG_URL unset");

const arm = async (client, label) => {
  const where = { isDeleted: false };
  const total = await client.unit.count({ where });
  const grouped = await client.unit.groupBy({ by: ["buildingId"], where, _count: { _all: true } });
  const nullGroup = grouped.filter((g) => g.buildingId === null || g.buildingId === undefined);
  const nullCount = await client.unit.count({ where: { ...where, buildingId: null } });
  const sumOfGroups = grouped.reduce((n, g) => n + g._count._all, 0);
  let isSet = null;
  let nullOrUnset = null;
  try { isSet = await client.unit.count({ where: { ...where, buildingId: { isSet: false } } }); } catch { isSet = null; }
  try { nullOrUnset = await client.unit.count({ where: { AND: [where, { OR: [{ buildingId: null }, { buildingId: { isSet: false } }] }] } }); } catch { nullOrUnset = null; }
  return {
    arm: label,
    unitsWhereIsDeletedFalse: total,
    groupByBuildingIdGroups: grouped.length,
    groupsWithNullBuildingId: nullGroup.length,
    nullGroupCount: nullGroup.map((g) => g._count._all),
    sumOfGroupCounts: sumOfGroups,
    unitsLostByGroupBy: total - sumOfGroups,
    countWhereBuildingIdNull: nullCount,
    // Prisma on MongoDB tells a MISSING field from an explicit null: `isSet` is the operator for
    // the first and it does not exist on the PostgreSQL client, so the arm that cannot be asked
    // reports null rather than a number.
    countWhereBuildingIdIsSetFalse: isSet,
    countWhereNullOrIsSetFalse: nullOrUnset,
  };
};

const mongo = new Mongo({ datasources: { db: { url: mongoUrl } } });
const pg = new Pg({ datasources: { db: { url: pgUrl } } });
try {
  const out = { takenAt: new Date().toISOString(), arms: [await arm(mongo, "MongoDB"), await arm(pg, "PostgreSQL")] };
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
} catch (e) {
  cannot(String(e && e.message ? e.message : e));
} finally {
  await mongo.$disconnect().catch(() => {});
  await pg.$disconnect().catch(() => {});
}
