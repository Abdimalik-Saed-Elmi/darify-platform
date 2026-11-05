import { Router } from "express";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import {
  listLeaseDocuments,
  uploadLeaseDocument,
} from "@/controller/admin/lease/LeaseDocumentController";

const router = Router({ mergeParams: true });

router.get("/", listLeaseDocuments);
router.post(
  "/",
  companyDocumentsUpload,
  validateUploadedFileContent,
  uploadLeaseDocument,
);

export default router;
