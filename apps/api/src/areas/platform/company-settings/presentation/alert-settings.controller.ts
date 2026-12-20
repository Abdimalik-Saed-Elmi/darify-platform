import { Controller, Get, Inject, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { ALERT_SETTINGS, type AlertSettings, type AlertSettingsPort } from "../application/company-settings-b";
import { ALERT_SETTINGS_ROUTE } from "./company-settings.routes";

/**
 * A COMPANY'S ALERT SETTINGS ON NESTJS (issue #233, P2-19), which NotificationSettingsController.ts served on Express:
 * whether maintenance alert Messages go to staff, on the channels the automation settings enable. There are no in-app
 * notifications. Each handler is its Express handler transcribed (Phase 2 preserves Express behaviour).
 */
@Controller()
export class AlertSettingsController {
  constructor(@Inject(ALERT_SETTINGS) private readonly settings: AlertSettingsPort) {}

  private answer(res: Response, { id, maintenanceAlertsEnabled }: AlertSettings): void {
    res.status(200).json({ success: true, data: { id, maintenanceAlertsEnabled } });
  }

  /** GET /settings/notifications. Makes the CompanySettings row when the Company has none. */
  @Get(ALERT_SETTINGS_ROUTE)
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      this.answer(res, await this.settings.getOrCreate(companyId));
    } catch (error) {
      console.error("Error fetching alert settings:", error);
      res.status(500).json({ success: false, error: "Failed to fetch alert settings" });
    }
  }

  /** PUT /settings/notifications { maintenanceAlertsEnabled }. */
  @Put(ALERT_SETTINGS_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const { maintenanceAlertsEnabled } = req.body;
      if (maintenanceAlertsEnabled !== undefined && typeof maintenanceAlertsEnabled !== "boolean") {
        res.status(400).json({ success: false, error: "maintenanceAlertsEnabled must be a boolean" });
        return;
      }

      await this.settings.getOrCreate(companyId);
      this.answer(res, await this.settings.update(companyId, maintenanceAlertsEnabled !== undefined ? { maintenanceAlertsEnabled } : {}));
    } catch (error) {
      console.error("Error updating alert settings:", error);
      res.status(500).json({ success: false, error: "Failed to update alert settings" });
    }
  }
}
