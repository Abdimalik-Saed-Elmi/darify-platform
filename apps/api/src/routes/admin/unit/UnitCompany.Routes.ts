import { Router } from "express";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import { activeCompanyCurrency } from "@/services/company-currency";
import {
  bulkAssignUnitType,
  makeGetCompanyUnitById,
  listCompanyUnits,
  uploadUnitGallery,
  uploadUnitImage,
} from "@/controller/admin/unit/UnitCompanyController";

const router = Router();

router.get("/", listCompanyUnits);
router.post("/bulk-assign-type", bulkAssignUnitType);
router.post(
  "/upload/:unitId/image",
  companyDocumentsUpload,
  validateUploadedFileContent,
  uploadUnitImage,
);
router.post(
  "/upload/:unitId/gallery",
  companyDocumentsUpload,
  validateUploadedFileContent,
  uploadUnitGallery,
);
// Kernel split K-C6: the Company currency lookup is platform; the route composes it into the core handler.
router.get("/:unitId", makeGetCompanyUnitById({ companyCurrency: activeCompanyCurrency }));

export default router;
