/**
 * Company's lists of core rows (Buildings, Units, Documents), loaded by explicit
 * queries on the opaque `companyId`.
 *
 * Core models hold `companyId` as an opaque id with no declared relation, so
 * core depends on nothing (Q4-14; docs/findings/Q4-14-company-relation-count.md).
 * Company therefore has no `buildings`, `units` or `documents` back-relation
 * lists. The super-admin endpoints that used to `include` them rebuild exactly
 * the same lists here: same filters, same selections, same row order, same key
 * order. The responses are frozen (ADR-018) and pinned by
 * `src/controller/global/company-core-lists.characterisation.test.ts`.
 *
 * Every function takes a set of Company ids and returns a Map keyed by id, so
 * a list endpoint issues one query per list, as the relation include did.
 * Rows come back in the order the database returns them for the same filter,
 * which is the order the include returned them in.
 */
import prisma from "@/lib/prisma";

type Ids = readonly string[];

function groupByCompany<T extends { companyId: string }, R>(ids: Ids, rows: T[], shape: (row: T) => R): Map<string, R[]> {
  const out = new Map<string, R[]>(ids.map((id) => [id, []]));
  for (const row of rows) out.get(row.companyId)?.push(shape(row));
  return out;
}

/** The filter Prisma's relation loader used: the parent ids, as `$in`. */
const whereCompany = (ids: Ids) => ({ companyId: { in: [...ids] } });

/** `{ ...row }` without `companyId`, for selections that never asked for it. */
function withoutCompanyId<T extends { companyId: string }>(row: T): Omit<T, "companyId"> {
  const { companyId: _companyId, ...rest } = row;
  return rest;
}

const liveUnitIds = { where: { isDeleted: false }, select: { id: true } } as const;

/**
 * `GET /company/get` and `GET /company/get-by-id/:id` (formerly
 * `include: { buildings: { where: live, include: { units: live ids } }, documents: true, units: live ids }`).
 */
export async function companyListsForCompanyPage(ids: Ids) {
  const [buildings, documents, units] = await Promise.all([
    prisma.building.findMany({ where: { ...whereCompany(ids), isDeleted: false }, include: { units: liveUnitIds } }),
    prisma.document.findMany({ where: whereCompany(ids) }),
    prisma.unit.findMany({ where: { ...whereCompany(ids), isDeleted: false }, select: { id: true, companyId: true } }),
  ]);
  const b = groupByCompany(ids, buildings, (r) => r);
  const d = groupByCompany(ids, documents, (r) => r);
  const u = groupByCompany(ids, units, withoutCompanyId);
  return (id: string) => ({ buildings: b.get(id) ?? [], documents: d.get(id) ?? [], units: u.get(id) ?? [] });
}

/** `GET /company/report/:id` (formerly `include: { buildings: true, units: live ids, documents: true }`). */
export async function companyListsForCompanyReport(id: string) {
  const [buildings, units, documents] = await Promise.all([
    prisma.building.findMany({ where: whereCompany([id]) }),
    prisma.unit.findMany({ where: { ...whereCompany([id]), isDeleted: false }, select: { id: true } }),
    prisma.document.findMany({ where: whereCompany([id]) }),
  ]);
  return { buildings, units, documents };
}

/** `GET /company/branches/:id` (formerly `include: { buildings: { include: { staffAssignments, units } } }`). */
export async function companyBuildingsForBranches(id: string) {
  return prisma.building.findMany({
    where: whereCompany([id]),
    include: {
      staffAssignments: {
        where: { isDeleted: false, isActive: true },
        select: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              isActive: true,
            },
          },
        },
      },
      units: {
        where: { isDeleted: false },
        select: { id: true },
      },
    },
  });
}

/** Live Building and Unit counts per Company (formerly `_count: { buildings: live, units: live }`). */
export async function liveBuildingAndUnitCounts(ids: Ids): Promise<(id: string) => { buildings: number; units: number }> {
  const where = { ...whereCompany(ids), isDeleted: false };
  const [buildings, units] = await Promise.all([
    prisma.building.groupBy({ by: ["companyId"], where, _count: { _all: true } }),
    prisma.unit.groupBy({ by: ["companyId"], where, _count: { _all: true } }),
  ]);
  const count = (rows: Array<{ companyId: string; _count: { _all: number } }>) => new Map(rows.map((r) => [r.companyId, r._count._all]));
  const b = count(buildings);
  const u = count(units);
  return (id) => ({ buildings: b.get(id) ?? 0, units: u.get(id) ?? 0 });
}

/**
 * `getCompaniesReport` (unrouted): live Buildings `{ id, name, address, isActive }` and live Unit ids.
 * `extraBuildingSelect` carries the caller's `addressId` selection (step 4's address shim,
 * BUILDING_ADDRESS_ID_SELECT), so the caller can rebuild the address fields as it did on the include.
 */
export async function companyListsForCompaniesReport(ids: Ids, extraBuildingSelect: { addressId?: true } = {}) {
  const [buildings, units] = await Promise.all([
    prisma.building.findMany({
      where: { ...whereCompany(ids), isDeleted: false },
      select: { id: true, name: true, address: true, isActive: true, ...extraBuildingSelect, companyId: true },
    }),
    prisma.unit.findMany({ where: { ...whereCompany(ids), isDeleted: false }, select: { id: true, companyId: true } }),
  ]);
  const b = groupByCompany(ids, buildings, withoutCompanyId);
  const u = groupByCompany(ids, units, withoutCompanyId);
  return (id: string) => ({ buildings: b.get(id) ?? [], units: u.get(id) ?? [] });
}

/** `getPerformanceReport` (unrouted): live Buildings `{ id, isActive }`. */
export async function companyBuildingsForPerformanceReport(ids: Ids) {
  const buildings = await prisma.building.findMany({
    where: { ...whereCompany(ids), isDeleted: false },
    select: { id: true, isActive: true, companyId: true },
  });
  const b = groupByCompany(ids, buildings, withoutCompanyId);
  return (id: string) => b.get(id) ?? [];
}
