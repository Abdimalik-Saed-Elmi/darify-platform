/*
 * THE HARNESS LANE `m2-settings` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { authorize } from "@/middlewares/auth";
import { exportSystemConfig, getSystemHealth, getSystemSettings } from "@/controller/global/settings/SettingsController";
import integrationSettingsRoutes from "@/routes/global/integrationSettingsRoutes";
import emailTemplatesRoutes from "@/routes/global/email-templates.Routes";
import { getUtilitySettings } from "@/controller/utility/UtilityPortalController";
import utilitySettingsIntegrationRoutes from "@/routes/utility/settings-integration.Routes";
import utilityPdfRoutes from "@/routes/utility/pdf.Routes";

export function mount(app: Express): void {
  // ---- routes/global/index.ts: authenticate (harness), authorize(GLOBAL_ADMIN), then the mounts
  // in that file's own order - /settings first, then /settings/integrations, /settings/email-templates.
  const global = Router();
  global.use(authorize(UserRole.GLOBAL_ADMIN));
  const settings = Router();
  // settingsRoutes.ts:14-15 - its own authenticate (harness) and authorize(GLOBAL_ADMIN).
  settings.use(authorize(UserRole.GLOBAL_ADMIN));
  settings.get("/system", getSystemSettings);
  settings.get("/health", getSystemHealth);
  settings.get("/export", exportSystemConfig);
  global.use("/settings", settings);
  global.use("/settings/integrations", integrationSettingsRoutes);
  global.use("/settings/email-templates", emailTemplatesRoutes);
  app.use("/api/v1/global", global);

  // ---- routes/utility/index.ts:41-52, in that file's own order -------------------------------
  const utility = Router();
  utility.use(requireWritableCompany);
  utility.use(checkRole([UserRole.UTILITY_ADMIN]));
  utility.get("/settings", getUtilitySettings);
  utility.use("/settings", utilitySettingsIntegrationRoutes);
  utility.use("/settings/pdf", utilityPdfRoutes);
  app.use("/api/v1/utility", utility);
  return;
}
