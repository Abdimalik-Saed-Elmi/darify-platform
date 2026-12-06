/*
 * Ticket 70 - THE TWO PAGINATED MISSING-RELATION SITES, MEASURED ON A PLANTED LANE COPY: what each
 * page holds, in what order, with what totals, and HOW MANY ROWS THE SORTED READ RETURNED.
 *
 * It calls the sites' own handlers, as the application calls them, on whichever arm SUKAAN_DB
 * selects (lib/db-provider.ts) - DATABASE_URL for MongoDB, DATABASE_URL_POSTGRES for PostgreSQL -
 * over a matrix of pages placed around the missing-building block (ticket 69's planted Unit
 * T68-NO-BUILDING, which carries an Ownership, so BOTH sites can return it):
 *   s < M (the page holds only the planted Unit), s straddling M, s = M, s > M, the default page,
 *   the last partial page, skip beyond the total, an empty missing block (a search that matches
 *   one building only) and an all-missing block (a search that matches the planted Unit only),
 *   and unit-assignments' unassigned-only mode.
 *
 * THE ROW COUNT: the module's prisma client is replaced, before the handlers load, by the same
 * client with a query extension that adds up the rows every `unit.findMany` / `ownership.findMany`
 * whose orderBy walks `building` returned (the sorted read; reads by id are not counted). The
 * application's own client is extended, not rebuilt, so the PostgreSQL translation seam stays on.
 *
 * Per case it writes the serialized response (`<site>__<case>.json`, for a byte pin by `cmp`) and,
 * in summary.json, the page as labels `<building name or ->/<unitNumber>` (ids differ between the
 * engines; labels do not), the pagination block and rowsRead. Freeze the clock as the pin did
 * (NODE_OPTIONS --require scripts/m2/freeze-clock.cjs, HARNESS_FROZEN_NOW).
 *
 * Usage: npx ts-node -r tsconfig-paths/register --transpile-only \
 *          scripts/m2/measure-bounded-missing-relation-pages.ts <outdir>
 * Exit 0 = every case captured; 2 = could not answer. The verdicts are judge-bounded-missing-relation-pages.mjs's.
 */
import fs from "fs";
import path from "path";

const outDir = process.argv[2];
if (!outDir) {
  console.error("usage: measure-bounded-missing-relation-pages.ts <outdir>");
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });

const PLANT_UNIT_NUMBER = "T68-NO-BUILDING";
const counter = { rows: 0, reads: 0 };

async function main() {
  const prismaModule = await import("../../src/lib/prisma");
  const base = prismaModule.default as any;
  const sortedRead = (args: { orderBy?: unknown }) => JSON.stringify(args?.orderBy ?? null).includes('"building"');
  const count = async ({ args, query }: { args: any; query: (a: any) => Promise<any> }) => {
    const rows = await query(args);
    if (sortedRead(args)) {
      counter.rows += Array.isArray(rows) ? rows.length : 0;
      counter.reads += 1;
    }
    return rows;
  };
  const counted = base.$extends({ query: { unit: { findMany: count }, ownership: { findMany: count } } });
  // The handlers read `prisma_1.default` at call time (CommonJS interop), so they see the counted client.
  (prismaModule as any).default = counted;
  const { listOwnerUnits } = await import("../../src/controller/admin/owner/OwnerProfileController");
  const { listUnitAssignments } = await import("../../src/controller/admin/owner/UnitAssignmentController");

  const plant = await base.unit.findFirst({ where: { unitNumber: PLANT_UNIT_NUMBER }, select: { id: true, companyId: true, buildingId: true } });
  if (!plant) throw new Error(`no Unit ${PLANT_UNIT_NUMBER} on this arm - not a planted copy`);
  if (plant.buildingId != null) throw new Error(`the planted Unit has a buildingId on this arm`);
  const own = await base.ownership.findFirst({ where: { unitId: plant.id, isDeleted: false, isActive: true }, select: { ownerId: true } });
  if (!own) throw new Error("no active Ownership on the planted Unit (ticket 69's T69_PLANT_OWNERSHIP arm)");
  const companyId = plant.companyId;
  const ownerId = own.ownerId;
  // A search that matches ONE building's name and no Unit number: the empty missing block.
  const building = await base.building.findFirst({ where: { companyId, isDeleted: false }, orderBy: { name: "asc" }, select: { name: true } });
  if (!building) throw new Error("no Building in the planted Unit's company");

  type Q = Record<string, string>;
  const ua: Array<[string, Q]> = [
    ["s-lt-M_page1_limit1", { page: "1", limit: "1" }],
    ["straddle_page1_limit2", { page: "1", limit: "2" }],
    ["s-eq-M_page2_limit1", { page: "2", limit: "1" }],
    ["s-gt-M_page3_limit1", { page: "3", limit: "1" }],
    ["default_page1_limit20", {}],
    ["page2_limit5", { page: "2", limit: "5" }],
    ["last-partial_page3_limit20", { page: "3", limit: "20" }],
    ["beyond_page99_limit10", { page: "99", limit: "10" }],
    ["empty-missing-block_search-building", { page: "1", limit: "5", search: building.name }],
    ["all-missing-block_search-plant", { page: "1", limit: "5", search: PLANT_UNIT_NUMBER }],
    ["unassigned-only", { unassignedOnly: "true" }],
  ];
  const ou: Array<[string, Q]> = [
    ["s-lt-M_page1_limit1", { page: "1", limit: "1" }],
    ["straddle_page1_limit2", { page: "1", limit: "2" }],
    ["s-eq-M_page2_limit1", { page: "2", limit: "1" }],
    ["s-gt-M_page3_limit1", { page: "3", limit: "1" }],
    ["default_page1_limit10", { page: "1", limit: "10" }],
    ["last-partial_page2_limit10", { page: "2", limit: "10" }],
    ["beyond_page99_limit10", { page: "99", limit: "10" }],
    ["empty-missing-block_search-building", { page: "1", limit: "5", search: building.name }],
    ["all-missing-block_search-plant", { page: "1", limit: "5", search: PLANT_UNIT_NUMBER }],
  ];

  const stubRes = () => {
    const cap: { status: number; body: any } = { status: 200, body: undefined };
    const res = {
      status(code: number) {
        cap.status = code;
        return res;
      },
      json(body: unknown) {
        cap.body = body;
        return res;
      },
    };
    return { cap, res };
  };
  const label = (u: { unitNumber: string; building: { name: string } | null }) => `${u.building ? u.building.name : "-"}/${u.unitNumber}`;
  const user = { companyId, role: "ADMIN" };
  const cases: Record<string, unknown> = {};
  const run = async (site: string, handler: any, query: Q, params: Q, pick: (b: any) => any[]) => {
    counter.rows = 0;
    counter.reads = 0;
    const { cap, res } = stubRes();
    await handler({ user, params, query } as never, res as never);
    return { cap, labels: cap.status === 200 ? pick(cap.body).map(label) : null };
  };
  for (const [name, query] of ua) {
    const { cap, labels } = await run("unit-assignments", listUnitAssignments, query, {}, (b) => b.data);
    fs.writeFileSync(path.join(outDir, `unit-assignments__${name}.json`), JSON.stringify(cap, null, 2) + "\n");
    cases[`unit-assignments__${name}`] = { query, status: cap.status, labels, pagination: cap.body?.pagination ?? null, rowsRead: counter.rows, sortedReads: counter.reads };
  }
  for (const [name, query] of ou) {
    const { cap, labels } = await run("owner-units", listOwnerUnits, query, { ownerId }, (b) => b.data.map((r: any) => r.unit));
    fs.writeFileSync(path.join(outDir, `owner-units__${name}.json`), JSON.stringify(cap, null, 2) + "\n");
    cases[`owner-units__${name}`] = { query, status: cap.status, labels, pagination: cap.body?.pagination ?? null, rowsRead: counter.rows, sortedReads: counter.reads };
  }
  const summary = {
    arm: process.env.SUKAAN_DB || "mongo",
    frozenNow: process.env.HARNESS_FROZEN_NOW ?? null,
    plantUnitNumber: PLANT_UNIT_NUMBER,
    searchBuilding: building.name,
    cases,
  };
  fs.writeFileSync(path.join(outDir, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  await base.$disconnect();
  console.log(`measured ${Object.keys(cases).length} cases into ${outDir}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(String((e as Error)?.stack ?? e));
    process.exit(2);
  },
);
