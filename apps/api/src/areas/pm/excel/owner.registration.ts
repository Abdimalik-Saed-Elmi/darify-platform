import type { SheetImporter, SheetSource } from "@/areas/platform/excel/sheet-sources";
import { createPlannedOwners, planOwnerImport } from "./owner.import";
import { parseOwnerExportQuery, readOwnerExportRows } from "./owner.rows";

/**
 * THE OWNERS SHEET, READY TO BE HANDED IN (item Z, ticket 06).
 *
 * Wiring and no logic, named `.registration.ts` so the folder scan that makes the port safe - which
 * looks for `*.sheet.ts` - does not mistake it for a declaration.
 */

export const OWNER_SOURCE: SheetSource = {
  readRows: async (companyId, query, scope) => {
    const parsed = parseOwnerExportQuery(query);
    if (!parsed.ok) return { ok: false, errors: parsed.errors };
    // A list of PEOPLE is not narrowed by a list of buildings, exactly as the tenants export says.
    // Taking nothing from the scope is the honest reading rather than a filter that looks applied.
    void scope;
    return { ok: true, rows: await readOwnerExportRows(companyId, parsed.filters) };
  },
};

export const OWNER_IMPORTER: SheetImporter = {
  /*
   * Nothing is capped. `checkPlanLimit` counts buildings and nothing else, and the owner's un-record
   * ruling of 16 November - units are free and never counted - reads the same way one step along: a
   * company pays for buildings, not for the people attached to them.
   */
  allowanceResource: null,
  prepare: async (companyId, read) => {
    const plan = await planOwnerImport(companyId, read);
    return {
      rows: plan.rows.map((r) => ({ rowNumber: r.rowNumber, cells: r.cells, reasons: r.reasons })),
      willCreate: plan.willCreate,
      rejected: plan.rejected,
      commit: () => createPlannedOwners(companyId, plan),
    };
  },
  audit: (record, context) => ({
    // The entity the form's own audit entry names when an owner is created by hand.
    entityType: "USER",
    description: `Created property owner ${record.name} (imported from a spreadsheet)`,
    metadata: {
      ownerName: record.name,
      importRunId: context.importRunId,
      importedFromRow: record.rowNumber,
      fileName: context.fileName,
    },
  }),
};
