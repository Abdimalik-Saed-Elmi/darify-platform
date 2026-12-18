import { Controller, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { whatsAppSettingsSendTestSchema, whatsAppWebEnabledSchema } from "@/validation/admin/setting/WhatsAppSettingsValidation";
import { REQUEST_FAULTS, WHATSAPP_SETTINGS, type RequestFaultsPort, type WhatsAppLink, type WhatsAppSettingsPort } from "../application/company-settings";
import { WHATSAPP_CONNECT_ROUTE, WHATSAPP_DISCONNECT_ROUTE, WHATSAPP_SEND_TEST_ROUTE, WHATSAPP_SETTINGS_ROUTE } from "./company-settings.routes";

type Caller = { user?: { id?: string; companyId?: string } };

/**
 * A COMPANY'S WHATSAPP SETTINGS ON NESTJS (issue #221, P2-18), which WhatsAppSettingsController.ts served on Express: each
 * handler transcribed, the same checks in the same order (Phase 2 preserves Express behaviour).
 */
@Controller()
export class WhatsAppSettingsController {
  constructor(
    @Inject(WHATSAPP_SETTINGS) private readonly settings: WhatsAppSettingsPort,
    @Inject(REQUEST_FAULTS) private readonly faults: RequestFaultsPort,
  ) {}

  private answerLink(res: Response, { live, base, message }: WhatsAppLink): void {
    res.status(200).json({
      success: true,
      message,
      data: { ...base, webStatus: live.webStatus, qrCode: live.qrCode, error: live.error, configured: live.webStatus === "ready" },
    });
  }

  /** GET /settings/whatsapp. */
  @Get(WHATSAPP_SETTINGS_ROUTE)
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const data = await this.settings.current(companyId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      console.error("getWhatsAppSettings", error);
      res.status(500).json({ success: false, error: "Failed to fetch WhatsApp settings" });
    }
  }

  /** PUT /settings/whatsapp { enabled }. Refused until a phone is linked. */
  @Put(WHATSAPP_SETTINGS_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = whatsAppWebEnabledSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      if (!(await this.settings.isLinked(companyId))) {
        res.status(400).json({ success: false, error: "Link WhatsApp Web with the QR code before enabling messaging." });
        return;
      }

      const data = await this.settings.setEnabled(companyId, parsed.data.enabled);
      res.status(200).json({ success: true, data });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to update WhatsApp settings";
      res.status(400).json({ success: false, error: msg });
    }
  }

  /** POST /settings/whatsapp/web/connect. After an error, a session that did start is answered all the same. */
  @Post(WHATSAPP_CONNECT_ROUTE)
  async connect(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      this.answerLink(res, await this.settings.connect(companyId));
    } catch (error) {
      const companyId = (req as Caller).user?.companyId;
      if (companyId) {
        // The recovery can fail too: the alarm is raised and the answer stays the 400 with the ORIGINAL error.
        let recovered: WhatsAppLink | null = null;
        try {
          recovered = await this.settings.connectAfterError(companyId);
        } catch (recoveryFault) {
          await this.faults.report("POST /admin/settings/whatsapp/web/connect (recovery after a failed connect)", recoveryFault);
        }
        if (recovered) {
          this.answerLink(res, recovered);
          return;
        }
      }

      const msg = error instanceof Error ? error.message : "Failed to start WhatsApp Web session";
      res.status(400).json({ success: false, error: msg });
    }
  }

  /** POST /settings/whatsapp/web/disconnect. */
  @Post(WHATSAPP_DISCONNECT_ROUTE)
  async disconnect(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const data = await this.settings.disconnect(companyId);
      res.status(200).json({ success: true, message: "WhatsApp Web disconnected", data });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to disconnect WhatsApp Web";
      res.status(400).json({ success: false, error: msg });
    }
  }

  /** POST /settings/whatsapp/send-test. The message is logged SENT or FAILED, not awaited. */
  @Post(WHATSAPP_SEND_TEST_ROUTE)
  async sendTest(@Req() req: Request, @Res() res: Response): Promise<void> {
    const caller = (req as Caller).user;
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = whatsAppSettingsSendTestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      if (!(await this.settings.isLinked(companyId))) {
        res.status(400).json({ success: false, error: "WhatsApp Web is not connected. Link your device first." });
        return;
      }

      const { toPhone, message } = parsed.data;
      await this.settings.sendText(companyId, toPhone, message);
      void this.settings.logMessage({ companyId, sentById: caller?.id, to: toPhone, body: message, status: "SENT" });

      res.status(200).json({ success: true, message: "Test WhatsApp message sent successfully" });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "WhatsApp send test failed";
      const companyId = caller?.companyId;
      if (companyId && req.body?.toPhone && req.body?.message) {
        void this.settings.logMessage({ companyId, sentById: caller?.id, to: String(req.body.toPhone), body: String(req.body.message), status: "FAILED", error: msg });
      }
      res.status(400).json({ success: false, error: msg });
    }
  }
}
