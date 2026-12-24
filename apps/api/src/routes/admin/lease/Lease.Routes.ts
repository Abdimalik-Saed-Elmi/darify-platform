import { Router } from "express";
import {
  archiveLease,
  changeLeaseUnitHandler,
  deleteLease,
  processLeaseTermination,
  swapLeaseUnitsHandler,
  unarchiveLease,
  updateLease,
} from "@/controller/admin/lease/LeaseController";

const router = Router();

// ADR-060: GET / and GET /:leaseId are served by NestJS (src/business/pm/leases).
router.post("/swap-units", swapLeaseUnitsHandler);
router.put("/:leaseId/unit", changeLeaseUnitHandler);
router.post("/:leaseId/terminate", processLeaseTermination);
router.patch("/:leaseId/archive", archiveLease);
router.patch("/:leaseId/unarchive", unarchiveLease);
router.put("/:leaseId", updateLease);
router.delete("/:leaseId", deleteLease);

export default router;
