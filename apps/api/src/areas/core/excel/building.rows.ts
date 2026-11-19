import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { CellValue } from "@/kernel/excel/workbook";
import type { SheetColumn } from "@/kernel/excel/sheet-declaration";
import { BUILDING_ADDRESS_ID_OMIT, rebuildBuildingAddressFields } from "@/areas/core/address/building-address-compat";
import { buildingListQuerySchema } from "@/validation/admin/building/BuildingValidation";
import { BUILDING_SHEET } from "./building.sheet";

/**
 * THE ROWS BEHIND THE BUILDINGS EXPORT (item Z, ticket 02).
 *
 * "Export shows what the screen shows", so the filters here are the LIST endpoint's filters, built
 * by the same function the list uses (`buildingExportWhere`, which BuildingController now calls too).
 * Two copies of that `where` would be two different ideas of what the screen is showing, which is
 * the fault item Z exists to end.
 *
 * The cells come from the declaration, column by column, through `VALUE` below. Nothing here holds
 * its own list of columns: add one to `building.sheet.ts` and it appears in the export, the template
 * and the validator together - and if it has no way to be read, `building.rows.test.ts` fails rather
 * than the export quietly shipping a blank column.
 */

export interface BuildingExportFilters {
  search?: string;
  buildingKind?: "RESIDENTIAL" | "COMMERCIAL" | "MIXED_USE";
  isActive?: boolean;
  /** A building manager sees only their own buildings (the list endpoint's manager scope). */
  onlyIds?: readonly string[];
  /** Units outside Property Management, left out of the unit count as the list leaves them out. */
  excludeUnitIds?: readonly string[];
}

/**
 * An export is capped, and a cap is refused out loud rather than silently truncating. A file that
 * quietly stops at ten thousand rows is worse than no file: somebody reconciles against it.
 */
export const EXPORT_ROW_CAP = 10_000;

export class ExportTooLargeError extends Error {
  readonly code = "EXPORT_TOO_LARGE";
  constructor(
    readonly count: number,
    readonly cap: number = EXPORT_ROW_CAP,
  ) {
    super(`This export would hold ${count} rows, and the limit is ${cap}. Narrow it with a filter and try again.`);
    this.name = "ExportTooLargeError";
  }
}

/** The list screen's filter, in one place, used by the list and by the export. */
export function buildingExportWhere(companyId: string, filters: BuildingExportFilters): Prisma.BuildingWhereInput {
  const where: Prisma.BuildingWhereInput = {
    companyId,
    isDeleted: false,
    ...(filters.buildingKind ? { buildingKind: filters.buildingKind } : {}),
    ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
    ...(filters.search
      ? {
          OR: [
            { name: { contains: filters.search, mode: "insensitive" as const } },
            { city: { contains: filters.search, mode: "insensitive" as const } },
            { address: { contains: filters.search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  if (filters.onlyIds?.length) where.id = { in: [...filters.onlyIds] };
  return where;
}

/** What a building looks like to this file: its own columns, plus the counted units. */
type BuildingForExport = Record<string, unknown> & { id: string; unitCount: number };

/**
 * How each declared column is read off a building. Keyed by the declaration's `field`, so the two
 * cannot be matched up by position or by luck.
 */
const VALUE: Record<string, (b: BuildingForExport) => CellValue> = {
  name: (b) => text(b.name),
  code: (b) => text(b.code),
  buildingKind: (b) => text(b.buildingKind),
  streetAddress: (b) => text(b.streetAddress ?? b.address),
  city: (b) => text(b.city),
  state: (b) => text(b.state),
  postalCode: (b) => text(b.postalCode),
  country: (b) => text(b.country),
  location: (b) => text(b.location),
  phone: (b) => text(b.phone),
  email: (b) => text(b.email),
  floors: (b) => number(b.floors),
  totalUnits: (b) => number(b.totalUnits),
  yearBuilt: (b) => number(b.yearBuilt),
  yearRenovated: (b) => number(b.yearRenovated),
  parkingSpaces: (b) => number(b.parkingSpaces),
  propertyManager: (b) => text(b.propertyManager),
  managerPhone: (b) => text(b.managerPhone),
  managerEmail: (b) => text(b.managerEmail),
  description: (b) => text(b.description),
  notes: (b) => text(b.notes),
  // Export-only: what the screen shows and a sheet may not set.
  isActive: (b) => (b.isActive === false ? "Inactive" : "Active"),
  unitCount: (b) => b.unitCount,
};

const text = (v: unknown): CellValue => (v === null || v === undefined || v === "" ? null : String(v));
const number = (v: unknown): CellValue => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Declared columns with no way to be read. The export must not ship a column of blanks because
 * somebody added it to the declaration and nobody noticed here.
 */
export function columnsWithoutAValue(): string[] {
  return BUILDING_SHEET.columns.filter((c) => !(c.field in VALUE)).map((c) => c.field);
}

/** One cell, for one column of one building. */
export function buildingExportCell(column: SheetColumn, building: BuildingForExport): CellValue {
  const read = VALUE[column.field];
  if (!read) throw new Error(`The buildings export has no way to read the column "${column.field}"`);
  return read(building);
}

/**
 * The export's rows: the header row from the declaration, then one row per building, in the order
 * the list screen shows them.
 */
export async function readBuildingExportRows(
  companyId: string,
  filters: BuildingExportFilters = {},
  /**
   * The cap. Overridable for ONE reason: so the refusal can be proved against a real count from a
   * real query rather than a mocked one. Seeding ten thousand buildings to test a limit is a slow
   * test nobody runs, and mocking `count` on this client patches a throwaway object - `asGlobalClient`
   * is a getter that builds a fresh client, which has already cost this project one test that passed
   * while measuring nothing.
   */
  cap: number = EXPORT_ROW_CAP,
): Promise<CellValue[][]> {
  const missing = columnsWithoutAValue();
  if (missing.length) throw new Error(`The buildings export cannot read: ${missing.join(", ")}`);

  const where = buildingExportWhere(companyId, filters);
  const count = await prisma.building.count({ where });
  if (count > cap) throw new ExportTooLargeError(count, cap);

  const buildings = await prisma.building.findMany({
    where,
    // `addressId` is hidden by default (FROZEN_RESPONSE_OMIT), and `rebuildBuildingAddressFields`
    // needs it: without this the rebuild below silently does nothing and the export ships whatever
    // the ADR-018 mirror happens to hold - the stale half of the two. The list endpoint passes the
    // same omit for the same reason.
    omit: BUILDING_ADDRESS_ID_OMIT,
    orderBy: { createdAt: "desc" },
    take: cap,
  });
  // Address columns come from each Building's Address (ADR-029, ADR-018 shim). Without this the
  // export would answer with whatever the mirror happened to hold, which is the stale half.
  await rebuildBuildingAddressFields(prisma, buildings);

  const unitCounts = await countUnitsByBuilding(
    companyId,
    buildings.map((b) => (b as { id: string }).id),
    filters.excludeUnitIds,
  );

  const rows: CellValue[][] = [BUILDING_SHEET.columns.map((c) => c.header)];
  for (const building of buildings) {
    const fields = building as Record<string, unknown> & { id: string };
    // The counted unit total is not a Building column, so it is added here rather than cast on.
    const b: BuildingForExport = { ...fields, unitCount: unitCounts.get(fields.id) ?? 0 };
    rows.push(BUILDING_SHEET.columns.map((c) => buildingExportCell(c, b)));
  }
  return rows;
}

/**
 * One query for every building's unit count, rather than one per building. Ids only, so a company
 * with ten thousand units moves ten thousand short strings and not ten thousand records.
 */
async function countUnitsByBuilding(
  companyId: string,
  buildingIds: readonly string[],
  excludeUnitIds: readonly string[] = [],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (buildingIds.length === 0) return counts;
  const units = await prisma.unit.findMany({
    where: {
      companyId,
      isDeleted: false,
      buildingId: { in: [...buildingIds] },
      ...(excludeUnitIds.length ? { id: { notIn: [...excludeUnitIds] } } : {}),
    },
    select: { buildingId: true },
  });
  for (const unit of units) {
    const id = (unit as { buildingId: string | null }).buildingId;
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/**
 * The export's filters, parsed by the LIST endpoint's own schema.
 *
 * Not a second schema that happens to accept the same words: if `search` stops being trimmed, or a
 * fourth building kind appears, the export changes with the screen because it is the same parse.
 * `page` and `limit` are accepted and ignored - an export is the whole filtered set, up to the cap,
 * and silently exporting page 1 of 12 is how somebody reconciles against a twelfth of their data.
 */
export function parseBuildingExportQuery(query: unknown): { ok: true; filters: BuildingExportFilters } | { ok: false; errors: Record<string, string[] | undefined> } {
  const parsed = buildingListQuerySchema.safeParse(query);
  if (!parsed.success) return { ok: false, errors: parsed.error.flatten().fieldErrors };
  const { search, buildingKind, isActive } = parsed.data;
  return {
    ok: true,
    filters: {
      ...(search ? { search } : {}),
      ...(buildingKind ? { buildingKind } : {}),
      ...(isActive !== undefined ? { isActive } : {}),
    },
  };
}
