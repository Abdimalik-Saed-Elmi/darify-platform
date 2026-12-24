/*
 * THE HARNESS LANE `m2-settings` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import type { Express } from "express";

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
  // ADR-060: the platform's system settings and e-mail templates (src/platform/platform-settings).
  "GET /api/v1/global/settings/system",
  "GET /api/v1/global/settings/health",
  "GET /api/v1/global/settings/export",
  "GET /api/v1/global/settings/email-templates",
  "GET /api/v1/global/settings/email-templates/:id",
  // ADR-060: the platform's own providers (src/platform/platform-settings, src/platform/billing/platform-waafipay-settings).
  "GET /api/v1/global/settings/integrations/email",
  "GET /api/v1/global/settings/integrations/sms",
  "GET /api/v1/global/settings/integrations/whatsapp",
  "GET /api/v1/global/settings/integrations/waafipay",
] as const;

export function mount(_app: Express): void {
  // ADR-060: every route of /global/settings is served by NestJS; see `ported`.

  // #233: routes/utility/index.ts's /settings reads are served by NestJS; see `ported`.
}
