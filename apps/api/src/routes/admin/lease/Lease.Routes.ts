import { Router } from "express";
import {
  archiveLease,
  changeLeaseUnitHandler,
  deleteLease,
  getLease,
  listLeases,
  processLeaseTermination,
  swapLeaseUnitsHandler,
  unarchiveLease,
  updateLease,
} from "@/controller/admin/lease/LeaseController";

const router = Router();

router.get("/", listLeases);
router.post("/swap-units", swapLeaseUnitsHandler);
router.get("/:leaseId", getLease);
router.put("/:leaseId/unit", changeLeaseUnitHandler);
router.post("/:leaseId/terminate", processLeaseTermination);
router.patch("/:leaseId/archive", archiveLease);
router.patch("/:leaseId/unarchive", unarchiveLease);
router.put("/:leaseId", updateLease);
router.delete("/:leaseId", deleteLease);

export default router;
