import { Router } from "express";
import { requireModule } from "@/middlewares/module-switch";
import {
  changeMembershipHandler,
  createAssociationHandler,
  getAssociationHandler,
  listAssociationsHandler,
  periodOwnersHandler,
  quotaPreviewHandler,
  updateAssociationHandler,
} from "@/controller/admin/association/AssociationController";
import {
  attachBuildingHandler,
  changeCommitteeHandler,
  changeSharedPartsHandler,
  endBuildingAttachmentHandler,
  listAssociationBuildingAttachmentsHandler,
  listBuildingAttachmentsHandler,
  updateBuildingAttachmentHandler,
} from "@/controller/admin/association/BuildingAttachmentController";

const router = Router();

// Layer 1: the Association Management Module must be switched on (section F's switch, ENABLED_MODULES).
router.use(requireModule("assoc"));

router.get("/", listAssociationsHandler);
router.post("/", createAssociationHandler);
// The quota tool, stage one: compute a schedule from a basis without saving it (before the /:associationId routes).
router.post("/quota-preview", quotaPreviewHandler);
// Brief 16 item 4: the building-level attachment (before the /:associationId routes; none of these paths collides with them).
router.get("/buildings/:buildingId/attachments", listBuildingAttachmentsHandler);
router.post("/buildings/:buildingId/attachment", attachBuildingHandler);
router.patch("/buildings/:buildingId/attachment", updateBuildingAttachmentHandler);
router.post("/buildings/:buildingId/attachment/shared-parts", changeSharedPartsHandler);
router.post("/buildings/:buildingId/attachment/committee", changeCommitteeHandler);
router.post("/buildings/:buildingId/attachment/end", endBuildingAttachmentHandler);
router.get("/:associationId/building-attachments", listAssociationBuildingAttachmentsHandler);
router.get("/:associationId", getAssociationHandler);
router.patch("/:associationId", updateAssociationHandler);
router.post("/:associationId/membership", changeMembershipHandler);
router.get("/:associationId/period-owners", periodOwnersHandler);

export default router;
