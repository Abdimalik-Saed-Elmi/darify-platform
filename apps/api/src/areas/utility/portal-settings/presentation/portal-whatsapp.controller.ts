import { Controller, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { z } from "zod";
import { REQUEST_FAULTS, type RequestFaultsPort } from "@/areas/platform/company-settings/application/company-settings";
import { whatsAppSettingsSendTestSchema, whatsAppWebEnabledSchema } from "@/validation/admin/setting/WhatsAppSettingsValidation";
import { PORTAL_PROVIDERS, PORTAL_WHATSAPP, type PortalContext, type PortalProvidersPort, type PortalWhatsAppLink, type PortalWhatsAppPort } from "../application/portal-settings";
import { integrationMeta, type ProviderIntegration } from "../domain/portal-settings";
import { NO_REVERT, integrationOrRespond, portalContextOrRespond } from "./portal-request";
import { PORTAL_WHATSAPP_CONNECT_ROUTE, PORTAL_WHATSAPP_DISCONNECT_ROUTE, PORTAL_WHATSAPP_ROUTE, PORTAL_WHATSAPP_SEND_TEST_ROUTE } from "./portal-settings.routes";

const putSchema = whatsAppWebEnabledSchema.extend({ useCompanyDefaults: z.boolean().optional() });

/**
 * A UTILITY PROVIDER'S WHATSAPP SETTINGS ON NESTJS (issue #233, P2-19), which UtilityWhatsAppSettingsController.ts served on
 * Express: each handler transcribed, the same checks in the same order (Phase 2 preserves Express behaviour). A test message
 * is not logged here, as it was not on Express.
 */
@Controller()
export class PortalWhatsAppController {
  constructor(
    @Inject(PORTAL_PROVIDERS) private readonly providers: PortalProvidersPort,
    @Inject(PORTAL_WHATSAPP) private readonly settings: PortalWhatsAppPort,
    @Inject(REQUEST_FAULTS) private readonly faults: RequestFaultsPort,
  ) {}

  private answerLink(res: Response, { live, base, message }: PortalWhatsAppLink, meta: Record<string, unknown>): void {
    res.status(200).json({
      success: true,
      message,
      data: { ...base, ...meta, webStatus: live.webStatus, qrCode: live.qrCode, error: live.error, configured: live.webStatus === "ready" },
    });
  }

  /** GET /settings/whatsapp. */
  @Get(PORTAL_WHATSAPP_ROUTE)
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const of = await integrationOrRespond(this.providers, req, res);
      if (!of) return;

      const { view, isPersisted } = await this.settings.current(of);
      const meta = integrationMeta(of, isPersisted);
      res.status(200).json({ success: true, data: { ...view, ...meta, readOnly: meta.useCompanyDefaults } });
    } catch (error) {
      console.error("getUtilityWhatsAppSettings", error);
      res.status(500).json({ success: false, error: "Failed to fetch WhatsApp settings" });
    }
  }

  /** PUT /settings/whatsapp { enabled }. Refused until a phone is linked. { useCompanyDefaults: true } removes the own row. */
  @Put(PORTAL_WHATSAPP_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const of = await integrationOrRespond(this.providers, req, res);
      if (!of) return;

      const parsed = putSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      if (parsed.data.useCompanyDefaults === true) {
        if (!of.isOwnCompanyUtility) {
          res.status(400).json({ success: false, error: NO_REVERT });
          return;
        }
        const view = await this.settings.revert(of);
        res.status(200).json({ success: true, data: { ...view, ...integrationMeta(of, false), readOnly: true }, message: "Reverted to property company WhatsApp settings" });
        return;
      }

      if (!(await this.settings.isLinked(of.utilityCompanyId))) {
        res.status(400).json({ success: false, error: "Link WhatsApp Web with the QR code before enabling messaging." });
        return;
      }

      const view = await this.settings.setEnabled(of, parsed.data.enabled);
      res.status(200).json({ success: true, data: { ...view, ...integrationMeta(of, true), readOnly: false } });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to update WhatsApp settings";
      res.status(400).json({ success: false, error: msg });
    }
  }

  /**
   * POST /settings/whatsapp/web/connect, always the provider's OWN phone. After an error, a session that did start is
   * answered all the same; that answer has no `readOnly`.
   */
  @Post(PORTAL_WHATSAPP_CONNECT_ROUTE)
  async connect(@Req() req: Request, @Res() res: Response): Promise<void> {
    let ctx: PortalContext | null = null;
    try {
      ctx = await portalContextOrRespond(this.providers, req, res);
      if (!ctx) return;

      const of = await this.providers.integration(ctx.utilityCompanyId);
      if (!of) {
        res.status(404).json({ success: false, error: "Service provider not found" });
        return;
      }

      const link = await this.settings.connect(ctx);
      this.answerLink(res, link, { ...integrationMeta(of, true), readOnly: false });
    } catch (error) {
      if (ctx) {
        // Each await here can fail too: the alarm is raised and the answer stays the 400 with the ORIGINAL error.
        let recovered: PortalWhatsAppLink | null = null;
        try {
          recovered = await this.settings.connectAfterError(ctx);
        } catch (recoveryFault) {
          await this.faults.report("POST /utility/settings/whatsapp/web/connect (recovery after a failed connect)", recoveryFault);
        }
        if (recovered) {
          let of: ProviderIntegration | null = null;
          try {
            of = await this.providers.integration(ctx.utilityCompanyId);
          } catch (recoveryFault) {
            await this.faults.report("POST /utility/settings/whatsapp/web/connect (reading the integration context after a failed connect)", recoveryFault);
          }
          this.answerLink(res, recovered, of ? integrationMeta(of, true) : {});
          return;
        }
      }

      const msg = error instanceof Error ? error.message : "Failed to start WhatsApp Web session";
      res.status(400).json({ success: false, error: msg });
    }
  }

  /** POST /settings/whatsapp/web/disconnect. Refused to an "own service" that uses the property company's phone. */
  @Post(PORTAL_WHATSAPP_DISCONNECT_ROUTE)
  async disconnect(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const of = await integrationOrRespond(this.providers, req, res);
      if (!of) return;

      if (of.isOwnCompanyUtility && !(await this.settings.hasOwn(of.utilityCompanyId))) {
        res.status(400).json({ success: false, error: `Using ${of.parentCompanyName ?? "property company"} WhatsApp settings. Switch to custom settings before disconnecting.` });
        return;
      }

      const view = await this.settings.disconnect(of);
      res.status(200).json({ success: true, message: "WhatsApp Web disconnected", data: { ...view, ...integrationMeta(of, false), readOnly: false } });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to disconnect WhatsApp Web";
      res.status(400).json({ success: false, error: msg });
    }
  }

  /** POST /settings/whatsapp/send-test, from the phone in use. */
  @Post(PORTAL_WHATSAPP_SEND_TEST_ROUTE)
  async sendTest(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const of = await integrationOrRespond(this.providers, req, res);
      if (!of) return;

      const parsed = whatsAppSettingsSendTestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      if (!(await this.settings.isUsedPhoneLinked(of))) {
        res.status(400).json({ success: false, error: "WhatsApp Web is not connected. Link your device first." });
        return;
      }

      await this.settings.sendText(of, parsed.data.toPhone, parsed.data.message);
      res.status(200).json({ success: true, message: "Test WhatsApp message sent successfully" });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "WhatsApp send test failed";
      res.status(400).json({ success: false, error: msg });
    }
  }
}
