import { Controller, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { z } from "zod";
import { CREDENTIAL_CIPHER, EMAIL_PROVIDER, type CredentialCipherPort, type EmailProviderPort, type EmailSender } from "@/areas/platform/company-settings/application/company-settings";
import { emailFieldsSent, publicEmailPayload } from "@/areas/platform/company-settings/domain/company-settings";
import { emailSettingsPutSchema, emailSettingsTestSchema } from "@/validation/admin/setting/EmailSettingsValidation";
import { PORTAL_EMAIL, PORTAL_PROVIDERS, type PortalEmailPort, type PortalEmailRow, type PortalEmailUpdate, type PortalProvidersPort } from "../application/portal-settings";
import { integrationMeta, needsOwnSettings, ownSettingsFirst } from "../domain/portal-settings";
import { NO_REVERT, integrationOrRespond } from "./portal-request";
import { PORTAL_EMAIL_ROUTE, PORTAL_EMAIL_TEST_ROUTE } from "./portal-settings.routes";

const putSchema = emailSettingsPutSchema.extend({ useCompanyDefaults: z.boolean().optional() });

/** What an external provider with no row of its own is shown. */
const NO_ROW: PortalEmailRow = { id: "pending", fromName: null, emailAddress: null, resendApiKeyEncrypted: null, emailLastVerifiedAt: null };

/**
 * A UTILITY PROVIDER'S E-MAIL SETTINGS ON NESTJS (issue #233, P2-19), which UtilityEmailSettingsController.ts served on
 * Express: each handler transcribed, the same checks in the same order (Phase 2 preserves Express behaviour).
 */
@Controller()
export class PortalEmailController {
  constructor(
    @Inject(PORTAL_PROVIDERS) private readonly providers: PortalProvidersPort,
    @Inject(PORTAL_EMAIL) private readonly settings: PortalEmailPort,
    @Inject(CREDENTIAL_CIPHER) private readonly cipher: CredentialCipherPort,
    @Inject(EMAIL_PROVIDER) private readonly provider: EmailProviderPort,
  ) {}

  /** The sender the stored settings make, with the key sent instead of the stored one; null without a key or an address. */
  private senderFrom(stored: PortalEmailRow, keySent?: string | null): EmailSender | null {
    const fromEmail = stored.emailAddress?.trim();
    const apiKey = keySent?.trim() || (stored.resendApiKeyEncrypted ? this.cipher.decrypt(stored.resendApiKeyEncrypted) : null);
    return apiKey && fromEmail ? { apiKey, fromEmail, fromName: stored.fromName } : null;
  }

  /** GET /settings/email. */
  @Get(PORTAL_EMAIL_ROUTE)
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const of = await integrationOrRespond(this.providers, req, res);
      if (!of) return;

      const own = await this.settings.find(of.utilityCompanyId);
      const company = await this.settings.ofCompany(of.parentCompanyId);
      const meta = integrationMeta(of, Boolean(own));
      const shown = own ?? (of.isOwnCompanyUtility ? company : NO_ROW);
      res.status(200).json({ success: true, data: { ...publicEmailPayload(shown), ...meta, readOnly: meta.useCompanyDefaults } });
    } catch (error) {
      console.error("getUtilityEmailSettings", error);
      res.status(500).json({ success: false, error: "Failed to fetch email settings" });
    }
  }

  /** PUT /settings/email. Saves before it verifies the key. { useCompanyDefaults: true } removes the provider's own row. */
  @Put(PORTAL_EMAIL_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const of = await integrationOrRespond(this.providers, req, res);
      if (!of) return;

      const parsed = putSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const body = parsed.data;

      if (body.useCompanyDefaults === true) {
        if (!of.isOwnCompanyUtility) {
          res.status(400).json({ success: false, error: NO_REVERT });
          return;
        }
        await this.settings.remove(of.utilityCompanyId);
        const company = await this.settings.ofCompany(of.parentCompanyId);
        res.status(200).json({
          success: true,
          data: { ...publicEmailPayload(company), ...integrationMeta(of, false), readOnly: true },
          message: "Reverted to property company email settings",
        });
        return;
      }

      const existing = await this.settings.find(of.utilityCompanyId);
      const keySent = body.apiKey?.trim();
      const data: PortalEmailUpdate = emailFieldsSent(body);
      if (keySent) {
        if (!this.cipher.isConfigured()) {
          res.status(503).json({ success: false, error: "SMS_CREDENTIALS_KEY is not configured for encrypting secrets." });
          return;
        }
        data.resendApiKeyEncrypted = this.cipher.encrypt(keySent);
      }

      let saved = existing ?? (await this.settings.ensure(of.utilityCompanyId));
      if (existing || Object.keys(data).length) saved = await this.settings.update(of.utilityCompanyId, data);

      const apiKey = keySent || (saved.resendApiKeyEncrypted ? this.cipher.decrypt(saved.resendApiKeyEncrypted) : null);
      if (apiKey && saved.emailAddress?.trim()) {
        try {
          await this.provider.verifyKey(apiKey);
          saved = await this.settings.update(of.utilityCompanyId, { emailLastVerifiedAt: new Date() });
        } catch (verifyErr) {
          const msg = verifyErr instanceof Error ? verifyErr.message : "Resend API key verification failed";
          res.status(400).json({ success: false, error: msg });
          return;
        }
      } else if (!existing?.resendApiKeyEncrypted && !keySent) {
        res.status(400).json({ success: false, error: "Resend API key is required for custom service email settings" });
        return;
      }

      res.status(200).json({ success: true, data: { ...publicEmailPayload(saved), ...integrationMeta(of, true), readOnly: false } });
    } catch (error) {
      console.error("putUtilityEmailSettings", error);
      res.status(500).json({ success: false, error: "Failed to update email settings" });
    }
  }

  /**
   * POST /settings/email/test. Sent from the STORED address; a key sent is used only with a `fromEmail`. An outside provider
   * with no row of its own is refused before the provider is called.
   */
  @Post(PORTAL_EMAIL_TEST_ROUTE)
  async sendTest(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const of = await integrationOrRespond(this.providers, req, res);
      if (!of) return;

      const parsed = emailSettingsTestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const own = await this.settings.find(of.utilityCompanyId);
      if (needsOwnSettings(of, own)) {
        res.status(400).json({ success: false, error: ownSettingsFirst("e-mail") });
        return;
      }
      const company = await this.settings.ofCompany(of.parentCompanyId);
      const body = parsed.data;
      const sender = this.senderFrom(own ?? company, body.fromEmail ? body.apiKey : undefined);
      if (!sender) {
        res.status(400).json({ success: false, error: "Complete Resend settings (API key + from email) before sending a test email" });
        return;
      }

      const result = await this.provider.sendTest({ sender, to: body.to, subject: body.subject, message: body.message });
      if (own) await this.settings.update(of.utilityCompanyId, { emailLastVerifiedAt: new Date() });

      res.status(200).json({ success: true, message: "Test email sent successfully", data: result });
    } catch (error) {
      console.error("postUtilityEmailSettingsTest", error);
      const msg = error instanceof Error ? error.message : "Failed to send test email";
      res.status(400).json({ success: false, error: msg });
    }
  }
}
