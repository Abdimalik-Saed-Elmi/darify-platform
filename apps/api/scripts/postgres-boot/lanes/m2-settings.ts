/*
 * THE HARNESS LANE `m2-settings` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { authorize } from "@/middlewares/auth";
import { exportSystemConfig, getSystemHealth, getSystemSettings } from "@/controller/global/settings/SettingsController";
import integrationSettingsRoutes from "@/routes/global/integrationSettingsRoutes";
import emailTemplatesRoutes from "@/routes/global/email-templates.Routes";

/**
 * #233: the six utility/settings reads are served by NestJS (src/business/utility/portal-settings, through
 * src/routes/nest/ported-routes.ts); their Express routers (settings-integration.Routes.ts, pdf.Routes.ts) are deleted.
 */
export const ported = [
  "GET /api/v1/utility/settings",
  "GET /api/v1/utility/settings/email",
  "GET /api/v1/utility/settings/sms",
  "GET /api/v1/utility/settings/whatsapp",
  "GET /api/v1/utility/settings/pdf",
  "GET /api/v1/utility/settings/pdf/context",
] as const;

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

  // #233: routes/utility/index.ts's /settings reads are served by NestJS; see `ported`.
}
