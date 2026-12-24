import { Router } from "express";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import { uploadLeaseDocument } from "@/controller/admin/lease/LeaseDocumentController";

const router = Router({ mergeParams: true });

// ADR-060: GET / is served by NestJS (src/business/pm/leases).
router.post(
  "/",
  companyDocumentsUpload,
  validateUploadedFileContent,
  uploadLeaseDocument,
);

export default router;
