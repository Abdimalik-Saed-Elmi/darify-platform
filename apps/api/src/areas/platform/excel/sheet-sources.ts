import type { CellValue } from "@/kernel/excel/workbook";
import type { ReadResult } from "@/kernel/excel/read-rows";
import { parseBuildingExportQuery, readBuildingExportRows } from "@/areas/core/excel/building.rows";
import { createPlannedBuildings, planBuildingImport } from "@/areas/core/excel/building.import";
import { parseUnitExportQuery, readUnitExportRows } from "@/areas/core/excel/unit.rows";
import { createPlannedUnits, planUnitImport } from "@/areas/core/excel/unit.import";
import { parseUnitTypeExportQuery, readUnitTypeExportRows } from "@/areas/core/excel/unit-type.rows";
import { createPlannedUnitTypes, planUnitTypeImport } from "@/areas/core/excel/unit-type.import";
import type { AllowanceResource } from "./sheet-allowance-port";

/**
 * HOW ONE ENTITY'S ROWS ARE READ, AND HOW A FILE OF THEM IS WRITTEN (item Z, tickets 02 and 03).
 *
 * The declarations say what the columns ARE; these say what to do with them. They are kept apart
 * because they answer to different things: a declaration is a shape and can be checked by reading
 * it, while these run queries and belong to the area that owns the records. Buildings are core's, so
 * core reads and writes them; platform only knows which function to call.
 *
 * NEITHER CARRIES A KEY. They are paired with their declaration in `sheet-registry.ts`, in one entry
 * per sheet, and the key lives once - on the declaration. Until a review pointed it out there were
 * three lists each keyed by the string "buildings" and three identical finders, so adding the units
 * sheet meant editing four places and forgetting any one of them failed quietly.
 */

export interface SheetScope {
  /** A building manager sees only their own buildings; an administrator has no restriction. */
  onlyIds?: readonly string[];
  /**
   * Units the list screen leaves out of a manager's counts (brief 17: units outside Property
   * Management). The helper that computes them takes a Request and is mapped to `pm`, which platform
   * may not import - so the composition root computes them and passes them in, as it passes in the
   * plan allowance checker. This existed as a parameter with no caller until a review pointed out
   * that the route could supply it exactly as it supplies everything else.
   */
  excludeUnitIds?: readonly string[];
}

export type SheetRows =
  | { ok: true; rows: CellValue[][] }
  | { ok: false; errors: Record<string, string[] | undefined> };

/** Reads one entity's rows for an export, filtered as its list screen filters. */
export interface SheetSource {
  readRows: (companyId: string, query: unknown, scope: SheetScope) => Promise<SheetRows>;
}

/** One row as the import report sees it. What would be CREATED stays inside the closure. */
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
  commit: () => Promise<CreatedRecord[]>;
}

/** One created record, as the controller sees it. */
export interface CreatedRecord {
  id: string;
  name: string;
  rowNumber: number;
}

export interface AuditEntry {
  entityType: string;
  description: string;
  metadata: Record<string, unknown>;
}

export interface SheetImporter {
  /** What a created record counts against in the plan, or null when nothing is capped. */
  allowanceResource: AllowanceResource | null;
  prepare: (companyId: string, read: ReadResult) => Promise<PreparedImport>;
  /**
   * The audit entry for one created record.
   *
   * It lives with the importer and not in the controller because the controller is generic - its own
   * comment promises "one handler for every entity" - and it was writing `entityType: "BUILDING"`
   * and `buildingName` in so many words, which a review called out as the next ticket's edit waiting
   * to happen. Each entity now says how it is recorded.
   */
  audit: (record: CreatedRecord, context: { fileName: string; importRunId: string | null }) => AuditEntry;
}

export const BUILDINGS_SOURCE: SheetSource = {
  readRows: async (companyId, query, scope) => {
    const parsed = parseBuildingExportQuery(query);
    if (!parsed.ok) return { ok: false, errors: parsed.errors };
    const rows = await readBuildingExportRows(companyId, {
      ...parsed.filters,
      ...(scope.onlyIds ? { onlyIds: scope.onlyIds } : {}),
      ...(scope.excludeUnitIds ? { excludeUnitIds: scope.excludeUnitIds } : {}),
    });
    return { ok: true, rows };
  },
};

export const UNITS_SOURCE: SheetSource = {
  readRows: async (companyId, query, scope) => {
    const parsed = parseUnitExportQuery(query);
    if (!parsed.ok) return { ok: false, errors: parsed.errors };
    const rows = await readUnitExportRows(companyId, {
      ...parsed.filters,
      ...(scope.onlyIds ? { onlyBuildingIds: scope.onlyIds } : {}),
      ...(scope.excludeUnitIds ? { excludeUnitIds: scope.excludeUnitIds } : {}),
    });
    return { ok: true, rows };
  },
};

export const UNITS_IMPORTER: SheetImporter = {
  /*
   * Units are NEVER counted (the owner's un-record ruling of 16 November: "REMOVE THE CAP, NOT THE
   * FIELD - units are free, and they are never counted for money"). So nothing is asked of the plan
   * here, and that is a decision rather than an omission - which is why the field exists.
   */
  allowanceResource: null,
  prepare: async (companyId, read) => {
    const plan = await planUnitImport(companyId, read);
    return {
      rows: plan.rows.map((r) => ({ rowNumber: r.rowNumber, cells: r.cells, reasons: r.reasons })),
      willCreate: plan.willCreate,
      rejected: plan.rejected,
      commit: () => createPlannedUnits(companyId, plan),
    };
  },
  audit: (record, context) => ({
    entityType: "UNIT",
    // The words the form's own audit entry uses, so a unit created by import and one created by hand
    // read the same way in the trail.
    description: `Created unit ${record.name} (imported from a spreadsheet)`,
    metadata: {
      unitNumber: record.name,
      importRunId: context.importRunId,
      importedFromRow: record.rowNumber,
      fileName: context.fileName,
    },
  }),
};

export const UNIT_TYPES_SOURCE: SheetSource = {
  readRows: async (companyId, query) => {
    const parsed = parseUnitTypeExportQuery(query);
    if (!parsed.ok) return { ok: false, errors: parsed.errors };
    return { ok: true, rows: await readUnitTypeExportRows(companyId, parsed.filters) };
  },
};

export const UNIT_TYPES_IMPORTER: SheetImporter = {
  // A catalogue entry is not a thing a plan caps; only buildings are counted.
  allowanceResource: null,
  prepare: async (companyId, read) => {
    const plan = await planUnitTypeImport(companyId, read);
    return {
      rows: plan.rows.map((r) => ({ rowNumber: r.rowNumber, cells: r.cells, reasons: r.reasons })),
      willCreate: plan.willCreate,
      rejected: plan.rejected,
      commit: () => createPlannedUnitTypes(companyId, plan),
    };
  },
  audit: (record, context) => ({
    entityType: "UNIT_TYPE",
    description: `Created unit type ${record.name} (imported from a spreadsheet)`,
    metadata: {
      unitTypeName: record.name,
      importRunId: context.importRunId,
      importedFromRow: record.rowNumber,
      fileName: context.fileName,
    },
  }),
};

export const BUILDINGS_IMPORTER: SheetImporter = {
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
  audit: (record, context) => ({
    entityType: "BUILDING",
    description: `Created building: ${record.name} (imported from a spreadsheet)`,
    // `buildingName` is the key the FORM's audit entry uses, so a building created by import and one
    // created by hand read the same way in the trail.
    metadata: {
      buildingName: record.name,
      importRunId: context.importRunId,
      importedFromRow: record.rowNumber,
      fileName: context.fileName,
    },
  }),
};
