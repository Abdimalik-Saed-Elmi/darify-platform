import { Router } from "express";

import { authenticate, authorize } from "../../middlewares/auth";
import { UserRole } from "@prisma/client";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import {
  createCompany,
  deleteCompany,
  getAllCompanies,
  getCompanyById,
  makeUpdateCompany,
  toggleCompanyActiveStatus,
  getCompanyReport,
  getCompanyAnalytics,
  getAllCompaniesAnalytics,
  getCompanyBranches,
  updateCompanyBranches,
  uploadCompanyLogo,
  uploadCompanyDocument,
} from "../../controller/global/company/CompanyController";
import { getCompanyTimeZoneOptions } from "@/controller/admin/setting/CompanyProfileController";
import { COMPANY_TIME_ZONE_PORTS } from "@/routes/company-time-zone.ports";
import { createUser, deleteUser, getAllUsers, getUserById, resetUserApp, unlockUser, updateUser } from "@/controller/global/user/UserController";
// Phase 6: invite a login to set its own password (and re-invite when one has gone stale).
import { inviteUserToSetPassword } from "@/controller/global/user/UserInvitationController";
// Import the route modules
import dashboardRoutes from "./dashboardRoutes";
import settingsRoutes from "./settingsRoutes";
import integrationSettingsRoutes from "./integrationSettingsRoutes";
import emailTemplatesRoutes from "./email-templates.Routes";
import auditRoutes from "./auditRoutes";
// The owner's ruling B (14 November 2026): the platform's process faults, and marking one seen.
import platformAlarmRoutes from "./alarmRoutes";
import notificationRoutes from "./notificationRoutes";
import globalReportRoutes from "./report/Report.Routes";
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

// Company setup routes
globalRoutes.post("/company/setup", companyDocumentsUpload, validateUploadedFileContent, createCompany); // Create company with super admin
globalRoutes.get("/company/timezones", getCompanyTimeZoneOptions); // Brief 15 A: the time zone list for the searchable select
globalRoutes.get("/company/get", getAllCompanies); // Get all companies
globalRoutes.get("/company/get-by-id/:id", getCompanyById); // Get company by ID
globalRoutes.put("/company/update/:id", companyDocumentsUpload, validateUploadedFileContent, makeUpdateCompany(COMPANY_TIME_ZONE_PORTS)); // Update company (Brief 15 A: the zone guard)
globalRoutes.post("/company/upload/:id/logo", companyDocumentsUpload, validateUploadedFileContent, uploadCompanyLogo); // Upload company logo
globalRoutes.post("/company/upload/:id/document", companyDocumentsUpload, validateUploadedFileContent, uploadCompanyDocument); // Upload company document
globalRoutes.delete("/company/delete/:id", deleteCompany); // Delete company
globalRoutes.patch("/company/toggle-status/:id", toggleCompanyActiveStatus); // Toggle company active status
globalRoutes.get("/company/report/:id", getCompanyReport); // Get company report
globalRoutes.get("/company/analytics/:id", getCompanyAnalytics); // Get company analytics
globalRoutes.get("/company/analytics", getAllCompaniesAnalytics); // Get all companies analytics
globalRoutes.get("/company/branches/:id", getCompanyBranches); // Get company branches
globalRoutes.put("/company/branches/:id", updateCompanyBranches); // Update company branches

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
globalRoutes.use("/dashboard", dashboardRoutes);
globalRoutes.use("/settings", settingsRoutes);
globalRoutes.use("/settings/integrations", integrationSettingsRoutes);
globalRoutes.use("/settings/email-templates", emailTemplatesRoutes);
globalRoutes.use("/audit-logs", auditRoutes);
// ----- the owner's ruling B -----
globalRoutes.use("/alarms", platformAlarmRoutes);
globalRoutes.use("/notifications", notificationRoutes);
globalRoutes.use("/reports", globalReportRoutes);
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
