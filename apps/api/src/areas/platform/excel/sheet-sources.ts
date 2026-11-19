import type { CellValue } from "@/kernel/excel/workbook";
import { parseBuildingExportQuery, readBuildingExportRows } from "@/areas/core/excel/building.rows";

/**
 * WHERE AN EXPORT'S ROWS COME FROM (item Z, ticket 02).
 *
 * The declarations say what the columns ARE (sheet-registry.ts); this says how to read them for one
 * Company. They are kept apart because they answer to different things: a declaration is a shape and
 * can be checked by reading it, while a source runs a query and belongs to the area that owns the
 * records. Buildings are core's, so core reads them; platform only knows which function to call.
 *
 * `sheet-sources.test.ts` fails if a declaration has no source, so adding the units sheet cannot
 * leave `/sheets/units/export.xlsx` answering an empty workbook with a cheerful 200.
 */

export interface SheetScope {
  /** A building manager sees only their own buildings; an administrator has no restriction. */
  onlyIds?: readonly string[];
}

export type SheetRows =
  | { ok: true; rows: CellValue[][] }
  | { ok: false; errors: Record<string, string[] | undefined> };

export interface SheetSource {
  key: string;
  readRows: (companyId: string, query: unknown, scope: SheetScope) => Promise<SheetRows>;
}

export const SHEET_SOURCES: readonly SheetSource[] = [
  {
    key: "buildings",
    readRows: async (companyId, query, scope) => {
      const parsed = parseBuildingExportQuery(query);
      if (!parsed.ok) return { ok: false, errors: parsed.errors };
      const rows = await readBuildingExportRows(companyId, {
        ...parsed.filters,
        ...(scope.onlyIds ? { onlyIds: scope.onlyIds } : {}),
      });
      return { ok: true, rows };
    },
  },
];

export function sheetSource(key: string | undefined): SheetSource | null {
  if (!key) return null;
  return SHEET_SOURCES.find((s) => s.key === key) ?? null;
}
