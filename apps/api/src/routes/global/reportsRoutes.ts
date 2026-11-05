import { Router } from "express";
import { authenticate, authorize } from "../../middlewares/auth";
import { UserRole } from "@prisma/client";
import type { Request, Response } from "express";

const notImplemented = (_req: Request, res: Response) =>
  res.status(501).json({ success: false, error: "Reports module is not migrated to SkyProperty yet" });

const reportsRoutes = Router();

// Apply authentication middleware to all routes
reportsRoutes.use(authenticate);

// Apply authorization - only globalAdmin can access these routes
reportsRoutes.use(authorize(UserRole.GLOBAL_ADMIN));

// Reports routes
reportsRoutes.get("/companies", notImplemented);
reportsRoutes.get("/financial", notImplemented);
reportsRoutes.get("/performance", notImplemented);
reportsRoutes.get("/system", notImplemented);
reportsRoutes.get("/export", notImplemented);

export default reportsRoutes;
