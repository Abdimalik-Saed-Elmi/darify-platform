import { Router } from "express";
import {
  createCompanyMaintenanceRequest,
  deleteCompanyMaintenanceRequest,
  getCompanyMaintenanceById,
  listCompanyMaintenanceRequests,
  updateCompanyMaintenanceRequest,
} from "@/controller/admin/maintenance/MaintenanceCompanyController";
import { getMaintenanceRequestCosts } from "@/controller/admin/maintenance/MaintenanceCostController";

const router = Router();

router.get("/", listCompanyMaintenanceRequests);
router.post("/", createCompanyMaintenanceRequest);
router.get("/:maintenanceId/costs", getMaintenanceRequestCosts);
router.get("/:maintenanceId", getCompanyMaintenanceById);
router.put("/:maintenanceId", updateCompanyMaintenanceRequest);
router.delete("/:maintenanceId", deleteCompanyMaintenanceRequest);

export default router;
