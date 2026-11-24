import { Router } from "express";
import { getBranchReport } from "@/controller/admin/branch/Branch.Controller";

const router = Router({ mergeParams: true });

/**
 * Branch Report Routes
 * Provides detailed analytics and reports for specific branches
 * Base path: /branches/:branchId/reports
 */

// Get main branch report
router.get("/", getBranchReport);

// Get branch report (alias)
router.get("/summary", getBranchReport);

export default router;
