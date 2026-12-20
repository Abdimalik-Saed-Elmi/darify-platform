import { Router } from "express";
import {
  getCompanyProfile,
  getCompanyTimeZoneOptions,
  makeUpdateCompanyProfile,
} from "@/controller/admin/setting/CompanyProfileController";
import { COMPANY_TIME_ZONE_PORTS } from "@/routes/company-time-zone.ports";

const router = Router();

router.get("/", getCompanyProfile);
router.get("/timezones", getCompanyTimeZoneOptions); // Brief 15 A: the time zone list
router.put("/", makeUpdateCompanyProfile(COMPANY_TIME_ZONE_PORTS));
// POST /logo: #233 (P2-19) - on NestJS (src/areas/platform/company-settings CompanyLogoController).

export default router;
