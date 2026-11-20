import { Router } from "express";
import multer from "multer";

import type { NextFunction, Request, Response } from "express";
import { managerUnitIdsOutsidePm } from "@/utils/manager-scope";
import { checkPlanLimit, PlanLimitError } from "@/utils/plan-limits";
import { registerSheetAllowanceChecker } from "@/areas/platform/excel/sheet-allowance-port";
import { getSheetExport } from "@/areas/platform/excel/sheet-export.controller";
import {
  postSheetDryRun,
  postSheetImport,
  postSheetRejects,
} from "@/areas/platform/excel/sheet-import.controller";
import { getSheetTemplate } from "@/areas/platform/excel/sheet-template.controller";
import { registerModuleSheet } from "@/areas/platform/excel/sheet-registry";
import { TENANT_SHEET } from "@/areas/pm/excel/tenant.sheet";
import { TENANT_IMPORTER, TENANT_SOURCE } from "@/areas/pm/excel/tenant.registration";
import { OWNERSHIP_SHEET } from "@/areas/pm/excel/ownership.sheet";
import { OWNERSHIP_IMPORTER, OWNERSHIP_SOURCE } from "@/areas/pm/excel/ownership.registration";
import { OWNER_SHEET } from "@/areas/pm/excel/owner.sheet";
import { OWNER_IMPORTER, OWNER_SOURCE } from "@/areas/pm/excel/owner.registration";

/**
 * `/api/v1/admin/sheets` - the spreadsheet engine's routes (item Z, tickets 01 to 03).
 *
 * ONE ROUTER FOR EVERY ENTITY. The alternative was these five routes on each entity's own router,
 * which is eleven places to forget the Module switch and eleven places for a route to be shadowed by
 * `/:buildingId`. Here the key is a path segment and the declaration is looked up in the registry,
 * so adding the units sheet adds a declaration and no route at all.
 *
 * WHY THERE IS NO MODULE GATE ON THIS ROUTER YET, which is not an oversight.
 *
 * "Off means gone covers templates too" is the owner's instruction, and it bites on the Modules that
 * CAN be off - assoc and sales. Everything here is core or pm, and **pm has no switch**: it is on
 * for every Company (ADR-027). A gate would gate nothing today, while
 * `module-switch-proof.test.ts` holds a pin saying no route outside assoc, sales, the handover and
 * Property Management's own mounts may carry a gate at all. Weakening a live guard to make room for
 * a gate with nothing behind it is the wrong trade twice over.
 *
 * In its place is a mechanism, not a memory: `sheet-registry.test.ts` fails the moment a declaration
 * arrives with a Module on it, and says in the failure what must land in the same change -
 * `requireModulesFrom(req => modulesForSheet(req.params.key))` here, and that pin amended, reviewed
 * by somebody who did not write it. The quota basis (ticket 08) is the one that will trip it.
 *
 * Authentication, the writable-Company check and the ADMIN role all come from the parent router
 * (src/routes/admin/index.ts).
 */

/* -------------------------------------------------------------------------- the uploaded file ---- */
/*
 * In memory, because the file is parsed and then thrown away: writing a tenant list to disk on the
 * way past would leave somebody's data in a temp folder with nothing to clean it up.
 *
 * 5 MB is far more than a filled-in template needs (a thousand buildings is well under one) and
 * small enough that a parse cannot be handed a very large archive. The row cap in
 * `read-rows.ts` bounds the work AFTER the parse; this bounds the parse itself.
 *
 * The real content check is that the bytes parse as a workbook - `readDeclaredRows` refuses with
 * NOT_A_SPREADSHEET otherwise - which is a stronger test than a magic-byte sniff, since a .xlsx and
 * a .docx begin with the same four bytes of ZIP header.
 */
const sheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
}).single("file");

/* ------------------------------------------------------------------- the plan's allowance -------- */
/*
 * Platform may not import billing, so the engine asks through a port and the composition root wires
 * it here - as core is handed the Company's country in Building.Routes.ts.
 *
 * `checkPlanLimit` takes an increment, so the whole file is asked for at once: a company with room
 * for two more buildings uploading a file of fifty is refused before anything is created, rather
 * than created up to the limit and then refused halfway, which is the partial landing the owner's
 * whole-file ruling exists to prevent.
 */
registerSheetAllowanceChecker(async (companyId, resource, increment) => {
  try {
    await checkPlanLimit(companyId, resource, increment);
    return null;
  } catch (e) {
    if (e instanceof PlanLimitError) {
      return {
        code: e.code,
        message: `${e.message} Nothing was created.`,
        limit: e.limit,
        current: e.current,
        requested: e.requested,
        planName: e.planName,
      };
    }
    throw e;
  }
});

/* ------------------------------------------------------- what the screen leaves out of a count --- */
/*
 * The list screen leaves units outside Property Management out of a MANAGER's unit count (brief 17).
 * `managerUnitIdsOutsidePm` takes a Request and is mapped to `pm`, which platform may not import, so
 * it is computed here - the composition root is the one place that may read every area - and left on
 * the request for the export to use. Empty for an administrator and for buildings with no Property
 * Management period, which is the overwhelming case.
 *
 * Tagged, so a test can walk the real router and prove the export carries it rather than trusting
 * that somebody remembered - the same idiom `module-switch.ts` uses for its gates.
 */
const withSheetScope = Object.assign(
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      (req as Request & { sheetExcludeUnitIds?: readonly string[] }).sheetExcludeUnitIds =
        await managerUnitIdsOutsidePm(req);
      next();
    } catch (err) {
      next(err);
    }
  },
  { sheetScope: true as const },
);

/* ---------------------------------------------------- the sheets platform may not import --------- */
/*
 * A Module's sheet is handed to the registry here, because this is the one place that may read every
 * area: platform reads kernel and core and nothing else (src/architecture/areas.ts), so it cannot
 * import a pm, assoc or sales declaration. Tenants are pm's; the plots sheet will be sales' and the
 * quota basis assoc's, and they arrive the same way.
 *
 * Wiring and no logic: what a tenants sheet IS lives in pm, next to the records it reads. The drift
 * test in sheet-rules.test.ts imports this file before it looks, so a sheet that exists on disk and
 * is not handed in here fails there rather than going quiet.
 */
registerModuleSheet({ declaration: TENANT_SHEET, source: TENANT_SOURCE, importer: TENANT_IMPORTER });
// Owners before unit owners, because that is the order they are filled in: the unit owners sheet
// refuses a row naming somebody who is not on the system yet, and this is the sheet that puts them
// there - the same relationship unit types have with units.
registerModuleSheet({ declaration: OWNER_SHEET, source: OWNER_SOURCE, importer: OWNER_IMPORTER });
registerModuleSheet({ declaration: OWNERSHIP_SHEET, source: OWNERSHIP_SOURCE, importer: OWNERSHIP_IMPORTER });

const router = Router();

router.get("/:key/template.xlsx", getSheetTemplate);
router.get("/:key/export.xlsx", withSheetScope, getSheetExport);
router.post("/:key/dry-run", sheetUpload, postSheetDryRun);
router.post("/:key/import", sheetUpload, postSheetImport);
router.post("/:key/rejects.xlsx", sheetUpload, postSheetRejects);

export default router;
