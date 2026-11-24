import { Router } from "express";
import {
  deleteOwnership,
  updateOwnership,
} from "@/controller/admin/unit/OwnershipController";

const router = Router();

router.put("/:ownershipId", updateOwnership);
router.delete("/:ownershipId", deleteOwnership);

export default router;
