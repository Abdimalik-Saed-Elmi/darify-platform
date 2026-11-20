import type { SheetImporter, SheetSource } from "@/areas/platform/excel/sheet-sources";
import { createPlannedOwnerships, planOwnershipImport } from "./ownership.import";
import { parseOwnershipExportQuery, readOwnershipExportRows } from "./ownership.rows";

/**
 * THE UNIT OWNERS SHEET, READY TO BE HANDED IN (item Z, ticket 06).
 *
 * The second sheet to arrive this way, and the one that proves the port was not built for tenants
 * alone: platform may not read pm, so the composition root hands it over
 * (`src/routes/admin/sheets/Sheets.Routes.ts`) and the folder scan in `sheet-rules.test.ts` fails if
 * it is ever forgotten.
 *
 * Named `.registration.ts` and not `.sheet.ts` deliberately: that scan looks for `*.sheet.ts`, and
 * this is wiring rather than a declaration.
 */

export const OWNERSHIP_SOURCE: SheetSource = {
  readRows: async (companyId, query, scope) => {
    const parsed = parseOwnershipExportQuery(query);
    if (!parsed.ok) return { ok: false, errors: parsed.errors };
    /*
     * Unlike the tenants sheet, BOTH halves of the scope apply here: the rows are units, so a
     * building manager's buildings would narrow them and the units the register leaves out of a
     * manager's view (brief 17) are left out of the file too.
     *
     * "Would", because no manager reaches this router: `/admin` is `authorize(ADMIN)` and a building
     * manager is refused 403 (pinned in `sheets.route.test.ts`). The first draft of this comment
     * claimed the guarantee rather than the plumbing, which a review called out. It is wired, it is
     * tested, and the day a manager is let in it will hold - including against a named building
     * outside their list, which `ownership.rows.ts` now intersects rather than obeying.
     */
    const rows = await readOwnershipExportRows(companyId, {
      ...parsed.filters,
      ...(scope.onlyIds ? { onlyBuildingIds: scope.onlyIds } : {}),
      ...(scope.excludeUnitIds ? { excludeUnitIds: scope.excludeUnitIds } : {}),
    });
    return { ok: true, rows };
  },
};

export const OWNERSHIP_IMPORTER: SheetImporter = {
  /*
   * Nothing is capped. `checkPlanLimit` counts buildings and nothing else, and an ownership is not a
   * thing a company buys more of - it is a fact about a unit it already pays for. Stated rather than
   * left blank, which is what this field is for.
   */
  allowanceResource: null,
  prepare: async (companyId, read) => {
    const plan = await planOwnershipImport(companyId, read);
    return {
      rows: plan.rows.map((r) => ({ rowNumber: r.rowNumber, cells: r.cells, reasons: r.reasons })),
      willCreate: plan.willCreate,
      rejected: plan.rejected,
      commit: () => createPlannedOwnerships(companyId, plan),
    };
  },
  audit: (record, context) => ({
    // The entity the form's own audit entry names for an assignment, so a unit given an owner by
    // import and one given an owner by hand read the same way in the trail.
    entityType: "OWNERSHIP",
    description: `Unit assignment: ${record.name} (imported from a spreadsheet)`,
    metadata: {
      unitAssignment: record.name,
      importRunId: context.importRunId,
      importedFromRow: record.rowNumber,
      fileName: context.fileName,
    },
  }),
};
