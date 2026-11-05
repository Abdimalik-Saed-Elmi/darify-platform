import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import { checkRole } from "@/middlewares/roles";
import { getGlobalDashboardOverview } from "@/controller/global/dashboard/DashboardController";

const router = Router();

// Apply authentication middleware
router.use(authenticate);
router.use(checkRole(["GLOBAL_ADMIN"]));

// Global dashboard overview
router.get("/overview", getGlobalDashboardOverview);

export default router;
