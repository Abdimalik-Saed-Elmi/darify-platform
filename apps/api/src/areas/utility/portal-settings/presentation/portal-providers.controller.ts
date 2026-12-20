import { Controller, Get, Inject, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { setActiveUtilityCompanySchema, utilitySettingsSchema } from "@/validation/utility/UtilityValidation";
import { PORTAL_PROVIDERS, type PortalProvidersPort } from "../application/portal-settings";
import { providerFieldsSent } from "../domain/portal-settings";
import { callerId, portalContextOrRespond } from "./portal-request";
import { ACTIVE_PROVIDER_ROUTE, MY_PROVIDERS_ROUTE, PORTAL_SETTINGS_ROUTE } from "./portal-settings.routes";

/**
 * THE PROVIDERS A UTILITY ADMIN WORKS FOR, AND THEIR RATES, ON NESTJS (issue #233, P2-19), which UtilityPortalController.ts
 * served on Express: each handler transcribed, the same checks in the same order (Phase 2 preserves Express behaviour).
 */
@Controller()
export class PortalProvidersController {
  constructor(@Inject(PORTAL_PROVIDERS) private readonly providers: PortalProvidersPort) {}

  /** GET /my-companies. */
  @Get(MY_PROVIDERS_ROUTE)
  async list(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companies = await this.providers.assigned(callerId(req));
      res.status(200).json({ success: true, data: companies });
    } catch (error) {
      logger.error("List my utility companies error:", error);
      res.status(500).json({ success: false, error: "Failed to list service providers" });
    }
  }

  /** PUT /active-company { utilityCompanyId }. */
  @Put(ACTIVE_PROVIDER_ROUTE)
  async setActive(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const parsed = setActiveUtilityCompanySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: "Validation failed", details: parsed.error.format() });
        return;
      }

      if (!(await this.providers.setActive(callerId(req), parsed.data.utilityCompanyId))) {
        res.status(403).json({ success: false, error: "You are not assigned to that service provider" });
        return;
      }

      const companies = await this.providers.assigned(callerId(req));
      res.status(200).json({ success: true, data: companies, message: "Active service provider updated" });
    } catch (error) {
      logger.error("Set active utility company error:", error);
      res.status(500).json({ success: false, error: "Failed to set active service provider" });
    }
  }

  /** GET /settings: every assigned provider, and `company` for the active one. */
  @Get(PORTAL_SETTINGS_ROUTE)
  async settings(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const ctx = await portalContextOrRespond(this.providers, req, res);
      if (!ctx) return;

      const companies = await this.providers.settings(ctx.assignedUtilityCompanyIds);
      const company = companies.find((c) => c.id === ctx.utilityCompanyId) ?? companies[0] ?? null;
      res.status(200).json({ success: true, data: { companies, company } });
    } catch (error) {
      logger.error("Get utility settings error:", error);
      res.status(500).json({ success: false, error: "Failed to load settings" });
    }
  }

  /** PUT /settings. `utilityCompanyId` in the body names another assigned provider; one not assigned is ignored. */
  @Put(PORTAL_SETTINGS_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const ctx = await portalContextOrRespond(this.providers, req, res);
      if (!ctx) return;

      const parsed = utilitySettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: "Validation failed", details: parsed.error.format() });
        return;
      }

      const named: unknown = req.body?.utilityCompanyId;
      const targetId = typeof named === "string" && ctx.assignedUtilityCompanyIds.includes(named) ? named : ctx.utilityCompanyId;
      const target = targetId === ctx.utilityCompanyId ? ctx.utilityCompany : await this.providers.findActive(targetId);
      if (!target) {
        res.status(403).json({ success: false, error: "You are not assigned to that service provider" });
        return;
      }

      const updated = await this.providers.update(targetId, providerFieldsSent(target.type, parsed.data));
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      logger.error("Update utility settings error:", error);
      res.status(500).json({ success: false, error: "Failed to update settings" });
    }
  }
}
