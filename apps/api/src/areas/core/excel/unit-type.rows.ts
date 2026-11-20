import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { cellForKind, type SheetColumn } from "@/kernel/excel/sheet-declaration";
import type { CellValue } from "@/kernel/excel/workbook";
import { UNIT_TYPE_SHEET } from "./unit-type.sheet";

/**
 * THE ROWS BEHIND THE UNIT TYPES EXPORT (item Z, ticket 07).
 *
 * The export a company reads BEFORE filling in a units sheet: these are the names the units importer
 * will be matching, in the catalogue's own spelling. That is its real job, which is why it is ordered
 * by name rather than by when somebody happened to create them.
 */

export interface UnitTypeExportFilters {
  /** Matched against the name, which is the only thing there is to search. */
  search?: string;
  isActive?: boolean;
}

/** A catalogue, not a register: a company with more than this many unit types has a different problem. */
export const UNIT_TYPE_EXPORT_ROW_CAP = 5_000;

export class UnitTypeExportTooLargeError extends Error {
  readonly code = "EXPORT_TOO_LARGE";
  constructor(
    readonly count: number,
    readonly cap: number = UNIT_TYPE_EXPORT_ROW_CAP,
  ) {
    super(`This export would hold ${count} rows, and the limit is ${cap}. Narrow it with a filter and try again.`);
    this.name = "UnitTypeExportTooLargeError";
  }
}

export function unitTypeExportWhere(companyId: string, filters: UnitTypeExportFilters): Prisma.UnitTypeWhereInput {
  return {
    companyId,
    isDeleted: false,
    ...(filters.isActive !== undefined ? { isActive: filters.isActive } : {}),
    ...(filters.search ? { name: { contains: filters.search, mode: "insensitive" as const } } : {}),
  };
}

type UnitTypeForExport = Record<string, unknown> & { id: string };

/** The one column that is not simply its field: the status, which reads as a word. */
const EXCEPTIONS: Record<string, (t: UnitTypeForExport) => CellValue> = {
  isActive: (t) => (t.isActive === false ? "Inactive" : "Active"),
};

export function unitTypeColumnsWithoutAValue(modelFields: readonly string[]): string[] {
  const known = new Set(modelFields);
  return UNIT_TYPE_SHEET.columns.filter((c) => !(c.field in EXCEPTIONS) && !known.has(c.field)).map((c) => c.field);
}

export function unitTypeExportCell(column: SheetColumn, unitType: UnitTypeForExport): CellValue {
  const exception = EXCEPTIONS[column.field];
  if (exception) return exception(unitType);
  return cellForKind(column.kind, unitType[column.field]);
}

export async function readUnitTypeExportRows(
  companyId: string,
  filters: UnitTypeExportFilters = {},
  cap: number = UNIT_TYPE_EXPORT_ROW_CAP,
): Promise<CellValue[][]> {
  const where = unitTypeExportWhere(companyId, filters);
  const count = await prisma.unitType.count({ where });
  if (count > cap) throw new UnitTypeExportTooLargeError(count, cap);

  const types = await prisma.unitType.findMany({ where, orderBy: [{ name: "asc" }], take: cap });

  const rows: CellValue[][] = [UNIT_TYPE_SHEET.columns.map((c) => c.header)];
  for (const type of types) {
    rows.push(UNIT_TYPE_SHEET.columns.map((c) => unitTypeExportCell(c, type as UnitTypeForExport)));
  }
  return rows;
}

/**
 * The export's filters. A name to search and whether to include the retired ones; there is nothing
 * else about a unit type to filter on, so nothing else is accepted.
 */
export function parseUnitTypeExportQuery(
  query: unknown,
): { ok: true; filters: UnitTypeExportFilters } | { ok: false; errors: Record<string, string[] | undefined> } {
  const q = (query ?? {}) as Record<string, unknown>;
  const errors: Record<string, string[] | undefined> = {};

  let isActive: boolean | undefined;
  if (q.isActive !== undefined && q.isActive !== "") {
    if (q.isActive === "true" || q.isActive === true) isActive = true;
    else if (q.isActive === "false" || q.isActive === false) isActive = false;
    else errors.isActive = ["Use true or false."];
  }

  const search = typeof q.search === "string" ? q.search.trim() : "";
  if (Object.keys(errors).length) return { ok: false, errors };

  return {
    ok: true,
    filters: {
      ...(search ? { search } : {}),
      ...(isActive !== undefined ? { isActive } : {}),
    },
  };
}
