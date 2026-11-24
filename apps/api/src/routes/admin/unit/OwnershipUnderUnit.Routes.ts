import { Router } from "express";
import {
  createOwnershipForUnit,
  listOwnershipsForUnit,
} from "@/controller/admin/unit/OwnershipController";

const router = Router({ mergeParams: true });

router.get("/", listOwnershipsForUnit);
router.post("/", createOwnershipForUnit);

export default router;
