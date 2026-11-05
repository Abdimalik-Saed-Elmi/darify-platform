import { Router } from "express";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import {
  bulkAssignUnitType,
  getCompanyUnitById,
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
router.get("/:unitId", getCompanyUnitById);

export default router;
