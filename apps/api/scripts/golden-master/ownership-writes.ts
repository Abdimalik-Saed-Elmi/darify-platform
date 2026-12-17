import { createOwnershipForUnit, deleteOwnership, updateOwnership } from "../../src/controller/admin/unit/OwnershipController";
import { bulkAssignUnitsToOwner, upsertUnitAssignment } from "../../src/controller/admin/owner/UnitAssignmentController";
import { bootstrapOwnerForUnit } from "../../src/controller/admin/owner/OwnerController";
import { makeUnitHandoverHandler } from "../../src/controller/admin/unit/UnitHandoverController";
import { UNIT_HANDOVER_PORTS } from "../../src/routes/admin/unit/UnitHandover.Routes";

/**
 * #207 (P3 M05): THE GOLDEN MASTER'S OWNERSHIP WRITES AND HANDOVER, as appended step O1/H1
 * (./extensions/07-o1-h1-ownership-handover.ts) calls them. At the pin these are the Express handlers the routers call
 * (the handover built over the composition root's ports, as UnitHandover.Routes.ts builds it); the slice re-points this
 * file to the NestJS controllers that serve the routes. Loaded with one dynamic import by ./handlers/ownership.ts.
 */
export const createOwnership = createOwnershipForUnit;
export { updateOwnership, deleteOwnership, upsertUnitAssignment, bulkAssignUnitsToOwner, bootstrapOwnerForUnit };
export const unitHandover = makeUnitHandoverHandler(UNIT_HANDOVER_PORTS);
