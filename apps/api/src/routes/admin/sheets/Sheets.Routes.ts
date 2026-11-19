import { Router } from "express";

import { getSheetExport } from "@/areas/platform/excel/sheet-export.controller";
import { getSheetTemplate } from "@/areas/platform/excel/sheet-template.controller";

/**
 * `/api/v1/admin/sheets` - the spreadsheet engine's routes (item Z, ticket 01).
 *
 * ONE ROUTER FOR EVERY ENTITY. The alternative was a template route on each entity's own router,
 * which is eleven places to forget the Module switch and eleven places for the route to be shadowed
 * by `/:buildingId`. Here the key is a path segment and the declaration is looked up in the
 * registry, so adding the units sheet adds a declaration and no route at all.
 *
 * WHY THERE IS NO MODULE GATE ON THIS ROUTER YET, which is not an oversight.
 *
 * "Off means gone covers templates too" is the owner's instruction, and it bites on the Modules that
 * CAN be off - assoc and sales. Everything ticket 01 ships is core or pm, and **pm has no switch**:
 * it is on for every Company (ADR-027). So a gate here would gate nothing today, while
 * `module-switch-proof.test.ts` holds a pin that says no route outside assoc, sales, the handover
 * and Property Management's own mounts may carry a gate at all. Weakening a live guard to make room
 * for a gate with nothing behind it is the wrong trade twice over.
 *
 * What stands in its place is a mechanism, not a memory: `sheet-registry.test.ts` fails the moment a
 * declaration arrives with a Module on it, and says in the failure what has to happen in the same
 * change - `requireModulesFrom(req => modulesForSheet(req.params.key))` mounted here, and that pin
 * amended, as its own reviewed change. The quota basis (ticket 08) is the one that will trip it.
 *
 * Authentication, the writable-Company check and the ADMIN role all come from the parent router
 * (src/routes/admin/index.ts).
 */
const router = Router();

router.get("/:key/template.xlsx", getSheetTemplate);
router.get("/:key/export.xlsx", getSheetExport);

export default router;
