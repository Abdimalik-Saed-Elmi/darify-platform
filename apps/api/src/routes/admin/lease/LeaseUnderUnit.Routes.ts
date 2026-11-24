import { Router } from "express";
import {
  createLeaseForUnit,
  listLeasesForUnit,
} from "@/controller/admin/lease/LeaseController";

const router = Router({ mergeParams: true });

router.get("/", listLeasesForUnit);
router.post("/", createLeaseForUnit);

export default router;
