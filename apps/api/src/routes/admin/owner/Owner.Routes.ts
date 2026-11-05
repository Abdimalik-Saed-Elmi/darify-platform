import { Router } from "express";
import {
  createOwner,
  deleteOwner,
  getOwnerById,
  listOwners,
  updateOwner,
} from "@/controller/admin/owner/OwnerController";
import {
  recordOwnerPayout,
  getOwnerLedger,
  recordOwnerTopUp,
} from "@/controller/admin/owner/OwnerFinanceController";
import {
  getOwnerSummary,
  listOwnerUnits,
  setOwnerUnitServiceCharge,
} from "@/controller/admin/owner/OwnerProfileController";
import { bulkAssignUnitsToOwner } from "@/controller/admin/owner/UnitAssignmentController";

const router = Router();

router.get("/", listOwners);
router.post("/", createOwner);
router.get("/:ownerId/ledger", getOwnerLedger);
router.get("/:ownerId/summary", getOwnerSummary);
router.get("/:ownerId/units", listOwnerUnits);
router.put("/:ownerId/units/:unitId/service-charge", setOwnerUnitServiceCharge);
router.post("/:ownerId/top-up", recordOwnerTopUp);
router.post("/:ownerId/payout", recordOwnerPayout);
router.post("/:ownerId/ownerships/bulk", bulkAssignUnitsToOwner);
// Legacy paths kept for older clients.
router.post("/:ownerId/deposit", recordOwnerTopUp);
router.post("/:ownerId/withdraw", recordOwnerPayout);
router.get("/:ownerId", getOwnerById);
router.put("/:ownerId", updateOwner);
router.delete("/:ownerId", deleteOwner);

export default router;
