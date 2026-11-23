import { Router } from "express";
import { requirePmForWrites } from "@/areas/platform/access/pm-write-gate";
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
  ensureOwnerTenantProfileEndpoint,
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
// One occupancy path (the owner, 23 November 2026, 17:00 section 1): the Owner's own Tenant profile,
// so a Lease on the Unit he lives in can name him like any other tenant. Idempotent.
/*
 * GATED FOR PM WRITES, unlike every other write on this router. `/owners` is never gated because it
 * writes platform's User; this one writes pm's Tenant, so a company without the Property Management
 * entitlement may not use it - the same answer `POST /admin/tenants` already gives. Listed in
 * PM_GATED_MOUNTS so the router walk judges it, and longest-match puts it ahead of `/owners`.
 */
router.post(
  "/:ownerId/tenant-profile",
  requirePmForWrites("/owners/:ownerId/tenant-profile"),
  ensureOwnerTenantProfileEndpoint,
);
// Legacy paths kept for older clients.
router.post("/:ownerId/deposit", recordOwnerTopUp);
router.post("/:ownerId/withdraw", recordOwnerPayout);
router.get("/:ownerId", getOwnerById);
router.put("/:ownerId", updateOwner);
router.delete("/:ownerId", deleteOwner);

export default router;
