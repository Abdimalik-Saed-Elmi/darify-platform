import { Router } from "express";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import {
  listTenantDocuments,
  uploadTenantDocument,
} from "@/controller/admin/tenant/TenantDocumentController";

const router = Router({ mergeParams: true });

router.get("/", listTenantDocuments);
router.post(
  "/",
  companyDocumentsUpload,
  validateUploadedFileContent,
  uploadTenantDocument,
);

export default router;
