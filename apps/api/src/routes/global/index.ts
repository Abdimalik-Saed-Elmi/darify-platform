import { Router } from "express";

import { authenticate, authorize } from "../../middlewares/auth";
import { UserRole } from "@prisma/client";
import { createUser, deleteUser, getAllUsers, getUserById, resetUserApp, unlockUser, updateUser } from "@/controller/global/user/UserController";
// Phase 6: invite a login to set its own password (and re-invite when one has gone stale).
import { inviteUserToSetPassword } from "@/controller/global/user/UserInvitationController";
// Import the route modules
import settingsRoutes from "./settingsRoutes";
import integrationSettingsRoutes from "./integrationSettingsRoutes";
import emailTemplatesRoutes from "./email-templates.Routes";
import billingRoutes from "./billingRoutes";
import paymentsRoutes from "./paymentsRoutes";
// ----- brief 9 SW -----
import entitlementRoutes from "./entitlementRoutes";
// ----- end brief 9 SW -----

const globalRoutes = Router();

// Apply authentication middleware to all routes
globalRoutes.use(authenticate);

// Apply authorization - only GLOBAL_ADMIN can access these routes
globalRoutes.use(authorize(UserRole.GLOBAL_ADMIN));

// ADR-060: /company, every route of it, is served by NestJS (src/platform/companies), behind this same chain.

// User setup routes
globalRoutes.post("/user/setup", createUser); // Create user
globalRoutes.get("/user/get", getAllUsers); // Get all users
globalRoutes.get("/user/get-by-id/:id", getUserById); // Get user by ID
globalRoutes.put("/user/update/:id", updateUser); // Update user
globalRoutes.delete("/user/delete/:id", deleteUser); // Delete user
globalRoutes.post("/user/unlock/:id", unlockUser); // End the lock after wrong passwords
globalRoutes.post("/user/reset-app/:id", resetUserApp); // A lost phone: reset another platform login's authenticator app
globalRoutes.post("/user/invite/:id", inviteUserToSetPassword); // Phase 6: invite them to set their own password


// Mount sub-routes
// ADR-060: /dashboard and /reports are served by NestJS (src/routes/nest/binders/reports.ts).
globalRoutes.use("/settings", settingsRoutes);
globalRoutes.use("/settings/integrations", integrationSettingsRoutes);
globalRoutes.use("/settings/email-templates", emailTemplatesRoutes);
// ADR-060: /audit-logs (src/platform/audit-log) and /alarms (src/business/books/alarms) are served by NestJS, every route of
// them, behind this same chain.
// ADR-060: /notifications is served by NestJS (src/platform/messaging), every route of it, behind this same chain and its own.
// #204: /plans and /promo-codes - the plan catalogue and the promo codes - are served by NestJS
// (src/platform/billing/catalogue), behind this same chain.
// Item 3 (the owner, PLATFORM.md section 2): what we gave one company on top of its plan. #153: /selling - the
// company overrides and the bill - is served by NestJS (src/platform/billing/overrides), behind this same chain.
globalRoutes.use("/companies", billingRoutes);
globalRoutes.use("/payments", paymentsRoutes);
// ----- brief 9 SW ----- platform staff hold the Module switches (ADR-027, ADR-043)
globalRoutes.use("/entitlements", entitlementRoutes);
// ----- end brief 9 SW -----

export default globalRoutes;
