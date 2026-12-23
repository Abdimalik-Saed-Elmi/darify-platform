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
  endBuildingAttachmentHandler,
  listAssociationBuildingAttachmentsHandler,
} from "@/controller/admin/association/BuildingAttachmentController";

const router = Router();

// Layer 1: the Association Management Module must be switched on (section F's switch, ENABLED_MODULES).
router.use(requireModule("assoc"));

router.get("/", listAssociationsHandler);
router.post("/", createAssociationHandler);
// The quota tool, stage one: compute a schedule from a basis without saving it (before the /:associationId routes).
router.post("/quota-preview", quotaPreviewHandler);
// Brief 16 item 4: the building-level attachment (before the /:associationId routes; none of these paths collides with them).
// #110 (P2-12): its periods read, its amendment, shared parts and committee are NestJS's (business/assoc/building-door);
// the attach and the end, which write money, stay here.
router.post("/buildings/:buildingId/attachment", attachBuildingHandler);
router.post("/buildings/:buildingId/attachment/end", endBuildingAttachmentHandler);
router.get("/:associationId/building-attachments", listAssociationBuildingAttachmentsHandler);
router.get("/:associationId", getAssociationHandler);
router.patch("/:associationId", updateAssociationHandler);
router.post("/:associationId/membership", changeMembershipHandler);
router.get("/:associationId/period-owners", periodOwnersHandler);

export default router;
