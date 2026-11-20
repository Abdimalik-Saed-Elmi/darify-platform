import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { cellForKind, type SheetColumn } from "@/kernel/excel/sheet-declaration";
import type { CellValue } from "@/kernel/excel/workbook";
import { companyUnitListQuerySchema } from "@/validation/admin/unit/UnitCompanyValidation";
import { UNIT_SHEET } from "./unit.sheet";

/**
 * THE ROWS BEHIND THE UNITS EXPORT (item Z, ticket 04).
 *
 * The company-wide Units register is the screen this mirrors (`GET /api/v1/admin/units`), and the
 * `where` below is the one that endpoint now calls - so "the export shows what the screen shows" is
 * the same function rather than two that agree today.
 *
 * WHAT IT DOES NOT MIRROR, and why. That screen can filter by occupancy, and occupancy is derived
 * from leases by `src/utils/occupancy.ts`, which is `pm` - core may not read it. So the export has no
 * occupancy filter and no occupancy column. The alternative was to filter on `Unit.status`, the
 * ADR-018 cache, which can disagree with what the screen derives; a file that sometimes contradicts
 * the screen is worse than a file that says less. The rest of the register's filters - building,
 * floor, unit type, unit number - are shared exactly.
 *
 * THE BUILDING ARRIVES AS A NAME, not an id. That is what makes the file round-trip: the same column
 * the import reads back resolves that name to a building (`unit.import.ts`).
 */

export interface UnitExportFilters {
  /** Matched against the unit number, as the register matches it. */
  search?: string;
  buildingId?: string;
  floorNumber?: number;
  unitType?: string;
  unitTypeId?: string;
  /** A building manager sees only their own buildings. */
  onlyBuildingIds?: readonly string[];
  /** Units the register leaves out (brief 17: outside Property Management). */
  excludeUnitIds?: readonly string[];
}

/** A unit export is capped, and the cap is refused out loud rather than truncating in silence. */
export const UNIT_EXPORT_ROW_CAP = 20_000;

export class UnitExportTooLargeError extends Error {
  readonly code = "EXPORT_TOO_LARGE";
  constructor(
    readonly count: number,
    readonly cap: number = UNIT_EXPORT_ROW_CAP,
  ) {
    super(`This export would hold ${count} rows, and the limit is ${cap}. Narrow it with a filter and try again.`);
    this.name = "UnitExportTooLargeError";
  }
}

/**
 * The register's filter, in one place, for the register and the export.
 *
 * Occupancy and the lease-assignment picker are NOT here: they are pm's, and the register adds them
 * to what this returns.
 */
export function unitExportWhere(companyId: string, filters: UnitExportFilters): Prisma.UnitWhereInput {
  const where: Prisma.UnitWhereInput = {
    companyId,
    isDeleted: false,
    ...(filters.floorNumber ? { floorNumber: filters.floorNumber } : {}),
    ...(filters.unitType ? { unitType: filters.unitType } : {}),
    ...(filters.unitTypeId ? { unitTypeId: filters.unitTypeId } : {}),
    ...(filters.search ? { unitNumber: { contains: filters.search, mode: "insensitive" as const } } : {}),
  };
  /*
   * A NAMED BUILDING IS INTERSECTED WITH THE MANAGER'S OWN LIST, never substituted for it.
   *
   * This read `if (filters.buildingId) where.buildingId = filters.buildingId` with a test saying an
   * explicit building wins "as the register's own check does". A review on ticket 06 checked the
   * register, and it does the opposite: `managerBuildingIdFilter` DENIES a manager who names a
   * building outside their list. Unreachable today - `/admin` is `authorize(ADMIN)` and a building
   * manager gets 403 - so this is a trap being closed rather than a hole being plugged, and an
   * out-of-scope building answers an empty file because the row reader cannot say "denied".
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

type UnitForExport = Record<string, unknown> & { id: string; building?: { name: string | null } | null };

const text = (v: unknown): CellValue => cellForKind("text", v);

/**
 * The columns that are not simply their own field: the building, which comes from the related
 * record rather than from a column on the Unit.
 */
const EXCEPTIONS: Record<string, (u: UnitForExport) => CellValue> = {
  building: (u) => text(u.building?.name),
};

/**
 * Declared columns this file cannot read off a Unit: not an exception above, and not a field of the
 * Unit model. The caller says what the model's fields are, read from `prisma/schema.prisma` in the
 * test - the schema is the only source that cannot go stale.
 */
export function unitColumnsWithoutAValue(modelFields: readonly string[]): string[] {
  const known = new Set(modelFields);
  return UNIT_SHEET.columns.filter((c) => !(c.field in EXCEPTIONS) && !known.has(c.field)).map((c) => c.field);
}

/** One cell: the exception if there is one, otherwise the field read as the declaration's kind. */
export function unitExportCell(column: SheetColumn, unit: UnitForExport): CellValue {
  const exception = EXCEPTIONS[column.field];
  if (exception) return exception(unit);
  return cellForKind(column.kind, unit[column.field]);
}

/** Header row, then one row per unit, in the order the register shows them. */
export async function readUnitExportRows(
  companyId: string,
  filters: UnitExportFilters = {},
  cap: number = UNIT_EXPORT_ROW_CAP,
): Promise<CellValue[][]> {
  const where = unitExportWhere(companyId, filters);
  const count = await prisma.unit.count({ where });
  if (count > cap) throw new UnitExportTooLargeError(count, cap);

  const units = await prisma.unit.findMany({
    where,
    // The building's NAME, which is the column a person reads and the importer resolves.
    include: { building: { select: { name: true } } },
    orderBy: [{ buildingId: "asc" }, { floorNumber: "asc" }, { unitNumber: "asc" }],
    take: cap,
  });

  const rows: CellValue[][] = [UNIT_SHEET.columns.map((c) => c.header)];
  for (const unit of units) {
    rows.push(UNIT_SHEET.columns.map((c) => unitExportCell(c, unit as UnitForExport)));
  }
  return rows;
}

/**
 * The export's filters, parsed by the register's own schema.
 *
 * The picker-only parameters (`forLeaseAssignment`, `includeUnitId`) and the occupancy filter are
 * accepted by that schema and ignored here: an export is the register, not the lease form's picker,
 * and occupancy is pm's to decide. `page` and `limit` are ignored for the same reason the buildings
 * export ignores them - a file that is silently page 1 of 12 is how somebody reconciles against a
 * twelfth of their data.
 */
export function parseUnitExportQuery(
  query: unknown,
): { ok: true; filters: UnitExportFilters } | { ok: false; errors: Record<string, string[] | undefined> } {
  const parsed = companyUnitListQuerySchema.safeParse(query);
  if (!parsed.success) return { ok: false, errors: parsed.error.flatten().fieldErrors };
  const data = parsed.data;
  return {
    ok: true,
    filters: {
      ...(data.search ? { search: data.search } : {}),
      ...(data.buildingId ? { buildingId: data.buildingId } : {}),
      ...(data.floorNumber ? { floorNumber: data.floorNumber } : {}),
      ...(data.unitType ? { unitType: data.unitType } : {}),
      ...(data.unitTypeId ? { unitTypeId: data.unitTypeId } : {}),
    },
  };
}
