import type { CellValue } from "@/kernel/excel/workbook";
import type { ReadResult } from "@/kernel/excel/read-rows";
import { parseBuildingExportQuery, readBuildingExportRows } from "@/areas/core/excel/building.rows";
import { createPlannedBuildings, planBuildingImport } from "@/areas/core/excel/building.import";
import type { AllowanceResource } from "./sheet-allowance-port";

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

/* ------------------------------------------------------------------ the way in (ticket 03) ----- */

/**
 * One row as the report sees it. The entity's own plan carries more - what it would create - and
 * that stays inside the closure below, so the controller never needs to know what a building is.
 */
export interface PreparedRow {
  rowNumber: number;
  cells: readonly CellValue[];
  reasons: string[];
}

export interface PreparedImport {
  rows: PreparedRow[];
  willCreate: number;
  rejected: number;
  /**
   * Write what was planned. The SAME plan the report was made from, so the dry run and the commit
   * cannot disagree: there is one decision, made once, and `commit` only carries it out.
   */
  commit: () => Promise<{ id: string; name: string; rowNumber: number }[]>;
}

export interface SheetImporter {
  key: string;
  /** What a created record counts against in the plan, or null when nothing is capped. */
  allowanceResource: AllowanceResource | null;
  prepare: (companyId: string, read: ReadResult) => Promise<PreparedImport>;
}

export const SHEET_IMPORTERS: readonly SheetImporter[] = [
  {
    key: "buildings",
    allowanceResource: "buildings",
    prepare: async (companyId, read) => {
      const plan = await planBuildingImport(companyId, read);
      return {
        rows: plan.rows.map((r) => ({ rowNumber: r.rowNumber, cells: r.cells, reasons: r.reasons })),
        willCreate: plan.willCreate,
        rejected: plan.rejected,
        commit: () => createPlannedBuildings(companyId, plan),
      };
    },
  },
];

export function sheetImporter(key: string | undefined): SheetImporter | null {
  if (!key) return null;
  return SHEET_IMPORTERS.find((i) => i.key === key) ?? null;
}
