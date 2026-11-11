import { Router } from "express";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import {
  getCompanyProfile,
  getCompanyTimeZoneOptions,
  makeUpdateCompanyProfile,
  uploadCompanyLogo,
} from "@/controller/admin/setting/CompanyProfileController";
import { COMPANY_TIME_ZONE_PORTS } from "@/routes/company-time-zone.ports";

const router = Router();

router.get("/", getCompanyProfile);
router.get("/timezones", getCompanyTimeZoneOptions); // Brief 15 A: the time zone list
router.put("/", makeUpdateCompanyProfile(COMPANY_TIME_ZONE_PORTS));
router.post(
  "/logo",
  companyDocumentsUpload,
  validateUploadedFileContent,
  uploadCompanyLogo,
);

export default router;
