import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { listDemoMessagesQuerySchema, scheduleDemoMessageSchema } from "@/validation/admin/setting/JobDemoValidation";
import { DEMO_MESSAGES, type DemoMessage, type DemoMessagesPort } from "../application/company-settings-b";
import { JOB_DEMO_ROUTE } from "./company-settings.routes";

type Caller = Request & { user?: { id?: string } };

const shown = (row: DemoMessage) => ({
  id: row.id,
  companyId: row.companyId,
  scheduledAt: row.scheduledAt.toISOString(),
  message: row.message,
  emailTo: row.emailTo,
  whatsappTo: row.whatsappTo,
  status: row.status,
  error: row.error,
  createdById: row.createdById,
  createdAt: row.createdAt.toISOString(),
  sentAt: row.sentAt?.toISOString() ?? null,
});

/**
 * TEMPORARY - remove later (job-demo). The demo e-mail and WhatsApp sends on NestJS (issue #233, P2-19), ported as
 * JobDemoController.ts served them on Express.
 */
@Controller()
export class JobDemoController {
  constructor(@Inject(DEMO_MESSAGES) private readonly messages: DemoMessagesPort) {}

  /** GET /settings/job-demo?limit=. */
  @Get(JOB_DEMO_ROUTE)
  async list(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = listDemoMessagesQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const userId = (req as Caller).user?.id;
      const [rows, user] = await Promise.all([this.messages.list(companyId, parsed.data.limit ?? 30), userId ? this.messages.contactOf(userId) : null]);

      res.status(200).json({
        success: true,
        data: {
          temporary: true,
          notice: "TEMPORARY / DEMO — schedules a background job that sends Email + WhatsApp at the chosen time. Polls every minute.",
          pollInterval: "every minute (* * * * *)",
          defaults: {
            emailTo: user?.email ?? "",
            whatsappTo: user?.phone ?? "",
            hint: "Defaults use your logged-in user email/phone. Override as needed. Email uses company Resend; WhatsApp requires a connected WA Web session.",
          },
          jobs: rows.map(shown),
        },
      });
    } catch (error) {
      logger.error("listJobDemo failed", error);
      res.status(500).json({ success: false, error: "Failed to list demo jobs" });
    }
  }

  /** POST /settings/job-demo. Writes the row; the background job sends it. */
  @Post(JOB_DEMO_ROUTE)
  async schedule(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = scheduleDemoMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const { message, emailTo, whatsappTo } = parsed.data;
      const row = await this.messages.schedule({ companyId, scheduledAt: new Date(parsed.data.scheduledAt), message, emailTo, whatsappTo, createdById: (req as Caller).user?.id ?? null });
      res.status(201).json({ success: true, message: "Demo send scheduled. The background job will deliver it when due (checks every minute).", data: shown(row) });
    } catch (error) {
      logger.error("scheduleJobDemo failed", error);
      res.status(500).json({ success: false, error: "Failed to schedule demo message" });
    }
  }
}
