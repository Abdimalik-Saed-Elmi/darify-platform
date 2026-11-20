import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { UserRole } from "@prisma/client";
import { formatBasisPointsPercent } from "@/areas/core/basis-points";
import { cellForKind } from "@/kernel/excel/sheet-declaration";
import type { CellValue } from "@/kernel/excel/workbook";
import { OWNERSHIP_SHEET } from "./ownership.sheet";

/**
 * THE ROWS BEHIND THE UNIT OWNERS EXPORT (item Z, ticket 06).
 *
 * ONE ROW PER UNIT, not one per Ownership, and that is the point of the file. The unit assignments
 * screen (`GET /admin/unit-assignments`) has three modes - assigned, unassigned, all - and the
 * unassigned one is the list somebody actually needs: every unit with nobody against it. Export
 * that, type an email and a date beside the ones you know, upload the same file. A row left blank
 * is left alone (`ownership.import.ts`), so the file does not have to be cut down first.
 *
 * A unit with JOINT owners gets one row per owner, each with its own Share. That is the only way a
 * 60/40 unit can be shown without a cell that lies, and it costs nothing: the import rejects both
 * rows on the way back in, because the unit already has an owner on record.
 *
 * WHAT IT DOES NOT MIRROR, said rather than implied. The register also searches by OWNER name and
 * filters by the unit's derived Occupancy. The search here is over the unit and its building,
 * because the rows are units; the occupancy filter is refused with a reason rather than accepted and
 * ignored, which is the line the tenants export already takes.
 */

export interface OwnershipExportFilters {
  /** Matched against the unit number and the building name - the file is a list of units. */
  search?: string;
  buildingId?: string;
  /** Only units that have an owner on record. */
  assignedOnly?: boolean;
  /** Only units that do not - the list this file exists for. */
  unassignedOnly?: boolean;
  /** A building manager sees only their own buildings. */
  onlyBuildingIds?: readonly string[];
  /** Units the register leaves out (brief 17: outside Property Management). */
  excludeUnitIds?: readonly string[];
}

export const OWNERSHIP_EXPORT_ROW_CAP = 20_000;

export class OwnershipExportTooLargeError extends Error {
  readonly code = "EXPORT_TOO_LARGE";
  constructor(
    readonly count: number,
    readonly cap: number = OWNERSHIP_EXPORT_ROW_CAP,
  ) {
    super(`This export would hold ${count} rows, and the limit is ${cap}. Narrow it with a filter and try again.`);
    this.name = "OwnershipExportTooLargeError";
  }
}

/** An active, undeleted Ownership. The one shape of "who owns it now", used by the export and the import. */
export const ACTIVE_OWNERSHIP = { isDeleted: false, isActive: true } as const;

export function ownershipExportWhere(companyId: string, filters: OwnershipExportFilters): Prisma.UnitWhereInput {
  const where: Prisma.UnitWhereInput = {
    companyId,
    isDeleted: false,
    ...(filters.search
      ? {
          OR: [
            { unitNumber: { contains: filters.search, mode: "insensitive" as const } },
            { building: { name: { contains: filters.search, mode: "insensitive" as const } } },
          ],
        }
      : {}),
    // "Has an owner" and "has none" are the same relation read two ways, so they cannot drift apart.
    ...(filters.assignedOnly ? { ownerships: { some: ACTIVE_OWNERSHIP } } : {}),
    ...(filters.unassignedOnly ? { ownerships: { none: ACTIVE_OWNERSHIP } } : {}),
  };
  /*
   * A NAMED BUILDING IS INTERSECTED WITH THE CALLER'S OWN LIST, never substituted for it. The units
   * export was written the other way - an explicit `buildingId` won outright - with a test that said
   * it was "as the register's own check does". It is not: the register calls
   * `managerBuildingIdFilter`, which DENIES a manager who names a building outside their list. A
   * review caught the discrepancy.
   *
   * Nobody can reach it today: the whole `/admin` router is `authorize(ADMIN)` and a building
   * manager is refused 403 (pinned in `sheets.route.test.ts`), so `onlyIds` is always empty here. It
   * is closed anyway, because the day somebody lets a manager at this export the override would hand
   * them a building they cannot see on the screen, and nothing would say so. An out-of-scope
   * building answers an empty file rather than a refusal: an empty file leaks nothing, and the row
   * reader has no way to say "denied".
   */
  const scoped = filters.onlyBuildingIds?.length ? [...filters.onlyBuildingIds] : null;
  if (filters.buildingId) {
    where.buildingId = scoped && !scoped.includes(filters.buildingId) ? { in: [] } : filters.buildingId;
  } else if (scoped) {
    where.buildingId = { in: scoped };
  }
  if (filters.excludeUnitIds?.length) where.id = { notIn: [...filters.excludeUnitIds] };
  return where;
}

/**
 * The schema fields this file reads, by model.
 *
 * Every column on this sheet is composed from three records, so there is no "is it a field of the
 * model" check to be had for free the way the units and tenants exports have one. The test reads
 * `prisma/schema.prisma` and fails if any name here is not a field of that model - so a renamed
 * column fails the build instead of exporting a column of blanks.
 */
export const OWNERSHIP_EXPORT_READS: Readonly<Record<string, readonly string[]>> = {
  Unit: ["id", "companyId", "isDeleted", "unitNumber", "buildingId", "floorNumber"],
  Ownership: ["unitId", "companyId", "isDeleted", "isActive", "startDate", "endDate", "ownerShare", "ownerId"],
  User: ["id", "name", "email", "phone", "role", "companyId"],
};

/** One row of the file, before it becomes cells. Its keys are the declaration's fields. */
export interface OwnershipExportRow {
  building: string | null;
  unitNumber: string | null;
  ownerEmail: string | null;
  startDate: Date | null;
  ownerName: string | null;
  ownerPhone: string | null;
  endDate: Date | null;
  ownerShare: string | null;
}

/** The declaration's columns, in order, read off a composed row. */
export function ownershipExportCells(row: OwnershipExportRow): CellValue[] {
  const values = row as unknown as Record<string, unknown>;
  return OWNERSHIP_SHEET.columns.map((c) => cellForKind(c.kind, values[c.field]));
}

/** Declared columns this file has nowhere to read from. The test expects none. */
export function ownershipColumnsWithoutAValue(): string[] {
  const keys: ReadonlyArray<keyof OwnershipExportRow> = [
    "building",
    "unitNumber",
    "ownerEmail",
    "startDate",
    "ownerName",
    "ownerPhone",
    "endDate",
    "ownerShare",
  ];
  const known = new Set<string>(keys as readonly string[]);
  return OWNERSHIP_SHEET.columns.filter((c) => !known.has(c.field)).map((c) => c.field);
}

export async function readOwnershipExportRows(
  companyId: string,
  filters: OwnershipExportFilters = {},
  cap: number = OWNERSHIP_EXPORT_ROW_CAP,
): Promise<CellValue[][]> {
  const where = ownershipExportWhere(companyId, filters);
  const count = await prisma.unit.count({ where });
  if (count > cap) throw new OwnershipExportTooLargeError(count, cap);

  const units = await prisma.unit.findMany({
    where,
    include: { building: { select: { name: true } } },
    orderBy: [{ buildingId: "asc" }, { floorNumber: "asc" }, { unitNumber: "asc" }],
    take: cap,
  });

  /*
   * Four queries for the whole file rather than two per unit - the count above, then these three. The owners are read separately from
   * the Ownerships on purpose: `Ownership.ownerId` is a login id, and reading the login through a
   * nested include would hand this file a User shape it does not need.
   */
  const ownerships = units.length
    ? await prisma.ownership.findMany({
        where: { companyId, unitId: { in: units.map((u) => u.id) }, ...ACTIVE_OWNERSHIP },
        select: { unitId: true, ownerId: true, startDate: true, endDate: true, ownerShare: true },
        orderBy: [{ ownerShare: "desc" }, { id: "asc" }],
      })
    : [];
  const ownerIds = [...new Set(ownerships.map((o) => o.ownerId))];
  const owners = ownerIds.length
    ? await prisma.user.findMany({
        where: { id: { in: ownerIds } },
        select: { id: true, name: true, email: true, phone: true },
      })
    : [];
  const ownerById = new Map(owners.map((u) => [u.id, u]));

  const held = new Map<string, typeof ownerships>();
  for (const o of ownerships) held.set(o.unitId, [...(held.get(o.unitId) ?? []), o]);

  const rows: CellValue[][] = [OWNERSHIP_SHEET.columns.map((c) => c.header)];
  for (const unit of units) {
    const building = (unit as { building?: { name: string | null } | null }).building?.name ?? null;
    const unitNumber = (unit as { unitNumber: string | null }).unitNumber ?? null;
    const mine = held.get(unit.id) ?? [];
    if (mine.length === 0) {
      // The row the file exists for: a unit with nobody against it, waiting for an email and a date.
      rows.push(
        ownershipExportCells({
          building,
          unitNumber,
          ownerEmail: null,
          startDate: null,
          ownerName: null,
          ownerPhone: null,
          endDate: null,
          ownerShare: null,
        }),
      );
      continue;
    }
    for (const o of mine) {
      const owner = ownerById.get(o.ownerId);
      rows.push(
        ownershipExportCells({
          building,
          unitNumber,
          ownerEmail: owner?.email ?? null,
          startDate: o.startDate ?? null,
          ownerName: owner?.name ?? null,
          ownerPhone: owner?.phone ?? null,
          endDate: o.endDate ?? null,
          // A row written before ADR-042's backfill could have no share at all; it is whole by
          // definition (one owner, 100%), and showing a blank would read as "unknown".
          ownerShare: formatBasisPointsPercent(o.ownerShare ?? 10_000),
        }),
      );
    }
  }
  return rows;
}

/** The role a unit's owner must hold. Named once, so the export and the import ask for the same thing. */
export const OWNER_ROLE = UserRole.PROPERTY_OWNER;

/**
 * The export's filters.
 *
 * Parsed here rather than by the register's own schema, for the reason the tenants export gives: the
 * register accepts `occupancyType`, which this file cannot honour, and `page`/`limit`, which would
 * make a file that is silently page 1 of 12. A filter that cannot be honoured is refused.
 */
export function parseOwnershipExportQuery(
  query: unknown,
): { ok: true; filters: OwnershipExportFilters } | { ok: false; errors: Record<string, string[] | undefined> } {
  const q = (query ?? {}) as Record<string, unknown>;
  const errors: Record<string, string[] | undefined> = {};

  if (q.occupancyType !== undefined && q.occupancyType !== "") {
    errors.occupancyType = [
      "The unit owners export does not filter on occupancy: occupancy is derived from leases, and " +
        "this file is about who owns a unit. Filter by building, or search by unit number.",
    ];
  }

  const flag = (key: string): boolean | undefined => {
    const v = q[key];
    if (v === undefined || v === "") return undefined;
    if (v === true || v === "true") return true;
    if (v === false || v === "false") return false;
    errors[key] = ["Use true or false."];
    return undefined;
  };
  const assignedOnly = flag("assignedOnly");
  const unassignedOnly = flag("unassignedOnly");
  if (assignedOnly === true && unassignedOnly === true) {
    errors.unassignedOnly = [
      "Ask for the units that have an owner, or the ones that do not - not both at once.",
    ];
  }

  const search = typeof q.search === "string" ? q.search.trim() : "";
  const buildingId = typeof q.buildingId === "string" ? q.buildingId.trim() : "";
  if (Object.keys(errors).length) return { ok: false, errors };

  return {
    ok: true,
    filters: {
      ...(search ? { search } : {}),
      ...(buildingId ? { buildingId } : {}),
      ...(assignedOnly === true ? { assignedOnly: true } : {}),
      ...(unassignedOnly === true ? { unassignedOnly: true } : {}),
    },
  };
}
