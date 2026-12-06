import { Router } from "express";
import {
  createCompanyFacilitiesBulk,
  deleteCompanyFacility,
  getCompanyFacilityById,
  listCompanyFacilities,
  updateCompanyFacility,
} from "@/controller/admin/facility/FacilityCompanyController";

const router = Router();

router.get("/", listCompanyFacilities);
router.post("/bulk", createCompanyFacilitiesBulk);
// POST "/" is served by NestJS (#103, src/areas/core/facility) on both mounts; this router no longer has it.
router.get("/:facilityId", getCompanyFacilityById);
router.put("/:facilityId", updateCompanyFacility);
router.delete("/:facilityId", deleteCompanyFacility);

export default router;
