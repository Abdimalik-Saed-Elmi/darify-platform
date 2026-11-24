import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import { checkRole } from "@/middlewares/roles";
import { getGlobalDashboardOverview } from "@/controller/global/dashboard/DashboardController";
import { getPlatformDashboard } from "@/controller/global/dashboard/PlatformDashboardController";

const router = Router();

// Apply authentication middleware
router.use(authenticate);
router.use(checkRole(["GLOBAL_ADMIN"]));

// Global dashboard overview
router.get("/overview", getGlobalDashboardOverview);

/*
 * Item 4 (the owner, PLATFORM.md section 6): the platform dashboard, in his order - money,
 * companies, opportunity, health, usage. A new route rather than a change to /overview, which a
 * live screen still reads and whose shape is frozen (ADR-018).
 */
router.get("/platform", getPlatformDashboard);

export default router;
