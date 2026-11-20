import type { SheetImporter, SheetSource } from "@/areas/platform/excel/sheet-sources";
import { createPlannedTenants, planTenantImport } from "./tenant.import";
import { parseTenantExportQuery, readTenantExportRows } from "./tenant.rows";

/**
 * THE TENANTS SHEET, READY TO BE HANDED IN (item Z, ticket 05).
 *
 * pm may read platform (`src/architecture/areas.ts`), so the shapes come from there; platform may
 * not read pm, which is why the composition root does the handing and not the registry.
 *
 * It lives HERE and not in the route file on purpose: a composition root is checked by nothing, and
 * the fewer decisions that live in one the better. The root's line is
 * `registerModuleSheet({ declaration: TENANT_SHEET, source: TENANT_SOURCE, importer: TENANT_IMPORTER })`
 * - wiring and no logic.
 *
 * The file is named `.registration.ts` rather than `.sheet.ts` deliberately: the folder scan that
 * makes the registration port safe looks for `*.sheet.ts`, and this is not a declaration.
 */

export const TENANT_SOURCE: SheetSource = {
  readRows: async (companyId, query, scope) => {
    const parsed = parseTenantExportQuery(query);
    if (!parsed.ok) return { ok: false, errors: parsed.errors };
    // `scope` carries a building manager's buildings and the units the register leaves out. Neither
    // narrows a list of PEOPLE - a tenant is not in a building, a lease is - so nothing is taken from
    // it here, and that is the honest reading rather than a filter that looks applied and is not.
    void scope;
    const rows = await readTenantExportRows(companyId, parsed.filters);
    return { ok: true, rows };
  },
};

export const TENANT_IMPORTER: SheetImporter = {
  /*
   * There is no plan limit on tenants. Not an omission: `checkPlanLimit` has no tenant resource at
   * all, and the owner's un-record ruling of 16 November - units are free and never counted - is the
   * same reasoning one step along. A company pays for buildings, not for people.
   */
  allowanceResource: null,
  prepare: async (companyId, read) => {
    const plan = await planTenantImport(companyId, read);
    return {
      rows: plan.rows.map((r) => ({ rowNumber: r.rowNumber, cells: r.cells, reasons: r.reasons })),
      willCreate: plan.willCreate,
      rejected: plan.rejected,
      commit: () => createPlannedTenants(companyId, plan),
    };
  },
  audit: (record, context) => ({
    entityType: "TENANT",
    description: `Created tenant ${record.name} (imported from a spreadsheet)`,
    metadata: {
      displayName: record.name,
      importRunId: context.importRunId,
      importedFromRow: record.rowNumber,
      fileName: context.fileName,
    },
  }),
};
