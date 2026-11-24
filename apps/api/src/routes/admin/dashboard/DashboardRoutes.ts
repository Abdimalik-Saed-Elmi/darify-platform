import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import { checkRole } from "@/middlewares/roles";
import { UserRole } from "@prisma/client";
import { getAdminPropertyDashboard } from "@/controller/admin/dashboard/DashboardController";

const router = Router();

router.use(authenticate);
router.use(checkRole([UserRole.ADMIN]));

router.get("/", getAdminPropertyDashboard);

export default router;
