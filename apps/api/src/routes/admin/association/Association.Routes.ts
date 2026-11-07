import { Router } from "express";
import { requireModule } from "@/middlewares/module-switch";
import {
  changeMembershipHandler,
  createAssociationHandler,
  getAssociationHandler,
  listAssociationsHandler,
  periodOwnersHandler,
  updateAssociationHandler,
} from "@/controller/admin/association/AssociationController";

const router = Router();

// Layer 1: the Association Management Module must be switched on (section F's switch, ENABLED_MODULES).
router.use(requireModule("assoc"));

router.get("/", listAssociationsHandler);
router.post("/", createAssociationHandler);
router.get("/:associationId", getAssociationHandler);
router.patch("/:associationId", updateAssociationHandler);
router.post("/:associationId/membership", changeMembershipHandler);
router.get("/:associationId/period-owners", periodOwnersHandler);

export default router;
