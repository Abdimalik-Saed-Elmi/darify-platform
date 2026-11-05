import { Router } from "express";
import {
  createCompanyFacilitiesBulk,
  createCompanyFacility,
  deleteCompanyFacility,
  getCompanyFacilityById,
  listCompanyFacilities,
  updateCompanyFacility,
} from "@/controller/admin/facility/FacilityCompanyController";

const router = Router();

router.get("/", listCompanyFacilities);
router.post("/bulk", createCompanyFacilitiesBulk);
router.post("/", createCompanyFacility);
router.get("/:facilityId", getCompanyFacilityById);
router.put("/:facilityId", updateCompanyFacility);
router.delete("/:facilityId", deleteCompanyFacility);

export default router;
