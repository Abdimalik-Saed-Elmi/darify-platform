import { Router } from "express";
import {
  globalReportCompaniesFinancials,
  globalReportPlatformSummary,
} from "@/controller/global/report/GlobalReportController";

const router = Router();

router.get("/platform-summary", globalReportPlatformSummary);
router.get("/companies-financials", globalReportCompaniesFinancials);

export default router;
