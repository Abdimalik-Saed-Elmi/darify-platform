import { Router } from "express";
import { attachPmBuildingHandler, changePmBuildingStartHandler, changePmBuildingUnitsHandler, endPmBuildingHandler, listPmBuildingAttachments } from "@/areas/pm/building-attachment.controller";

/**
 * /admin/pm/buildings/:buildingId (Brief 16 item 4; BRIEF-16-contracts.md section 3.3): the dated
 * fact "this Building is in Property Management", and the bulk attach and detach of its Units.
 * PM has no module switch (ADR-027); the admin router's chain applies, as on /admin/reservations.
 * Nothing is deleted: there is no DELETE route. A period ends by `…/attachment/end`.
 */
const router = Router({ mergeParams: true });

router.get("/attachments", listPmBuildingAttachments);
router.post("/attachment", attachPmBuildingHandler);
router.post("/attachment/units", changePmBuildingUnitsHandler);
router.post("/attachment/end", endPmBuildingHandler);
// Brief 19: puts right the start of the open period, as a recorded correction. Nothing is deleted.
router.post("/attachment/start", changePmBuildingStartHandler);

export default router;
