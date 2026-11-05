import { Router } from "express";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import {
  getCompanyProfile,
  updateCompanyProfile,
  uploadCompanyLogo,
} from "@/controller/admin/setting/CompanyProfileController";

const router = Router();

router.get("/", getCompanyProfile);
router.put("/", updateCompanyProfile);
router.post(
  "/logo",
  companyDocumentsUpload,
  validateUploadedFileContent,
  uploadCompanyLogo,
);

export default router;
