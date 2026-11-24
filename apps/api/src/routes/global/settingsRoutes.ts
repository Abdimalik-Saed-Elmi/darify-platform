import { Router } from "express";
import { authenticate, authorize } from "../../middlewares/auth";
import { UserRole } from "@prisma/client";
import {
  getSystemSettings,
  updateSystemSettings,
  getSystemHealth,
  exportSystemConfig,
} from "@/controller/global/settings/SettingsController";

const settingsRoutes = Router();

// Apply authentication and authorization middleware
settingsRoutes.use(authenticate);
settingsRoutes.use(authorize(UserRole.GLOBAL_ADMIN));

// Settings routes
settingsRoutes.get("/system", getSystemSettings);
settingsRoutes.put("/system", updateSystemSettings);
settingsRoutes.get("/health", getSystemHealth);
settingsRoutes.get("/export", exportSystemConfig);

export default settingsRoutes;
