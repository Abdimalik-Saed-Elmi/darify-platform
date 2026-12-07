import { Router } from "express";
import {
  deleteCompanyFacility,
  getCompanyFacilityById,
  listCompanyFacilities,
  updateCompanyFacility,
} from "@/controller/admin/facility/FacilityCompanyController";

const router = Router();

router.get("/", listCompanyFacilities);
// POST "/" (#103) and POST "/bulk" (#104) are served by NestJS (src/areas/core/facility) on both mounts;
// this router no longer has them.
router.get("/:facilityId", getCompanyFacilityById);
router.put("/:facilityId", updateCompanyFacility);
router.delete("/:facilityId", deleteCompanyFacility);

export default router;
