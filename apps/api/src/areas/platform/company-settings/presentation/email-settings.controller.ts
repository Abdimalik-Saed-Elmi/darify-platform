import { Controller, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { emailSettingsPutSchema, emailSettingsTestSchema } from "@/validation/admin/setting/EmailSettingsValidation";
import { emailFieldsSent, publicEmailPayload } from "../domain/company-settings";
import { CREDENTIAL_CIPHER, EMAIL_PROVIDER, EMAIL_SETTINGS, type CredentialCipherPort, type EmailProviderPort, type EmailSender, type EmailSettingsPort } from "../application/company-settings";
import { EMAIL_SETTINGS_ROUTE, EMAIL_SETTINGS_TEST_ROUTE } from "./company-settings.routes";

/**
 * A COMPANY'S E-MAIL SETTINGS ON NESTJS (issue #221, P2-18), which EmailSettingsController.ts served on Express. Phase 2
 * preserves Express behaviour: each handler is its Express handler transcribed - the same checks IN THE SAME ORDER, the
 * same bodies and log lines. The guards in front are the composition root's. The provider key is never answered.
 */
@Controller()
export class EmailSettingsController {
  constructor(
    @Inject(EMAIL_SETTINGS) private readonly settings: EmailSettingsPort,
    @Inject(CREDENTIAL_CIPHER) private readonly cipher: CredentialCipherPort,
    @Inject(EMAIL_PROVIDER) private readonly provider: EmailProviderPort,
  ) {}

  /** GET /settings/email. Makes the CompanySettings row when the Company has none. */
  @Get(EMAIL_SETTINGS_ROUTE)
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const settings = await this.settings.getOrCreate(companyId);
      res.status(200).json({ success: true, data: publicEmailPayload(settings) });
    } catch (error) {
      console.error("Error fetching email settings:", error);
      res.status(500).json({ success: false, error: "Failed to fetch email settings" });
    }
  }

  /** PUT /settings/email. The row is SAVED BEFORE the key is verified: a refused key is a 400 with the row changed. */
  @Put(EMAIL_SETTINGS_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = emailSettingsPutSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const existing = await this.settings.getOrCreate(companyId);
      const body = parsed.data;
      const data = emailFieldsSent(body);
      const keySent = body.apiKey?.trim();

      if (keySent) {
        if (!this.cipher.isConfigured()) {
          res.status(503).json({ success: false, error: "SMS_CREDENTIALS_KEY is not configured for encrypting secrets." });
          return;
        }
        data.resendApiKeyEncrypted = this.cipher.encrypt(keySent);
      }

      const settings = await this.settings.update(companyId, data);

      const apiKey = keySent || (settings.resendApiKeyEncrypted ? this.cipher.decrypt(settings.resendApiKeyEncrypted) : null);
      const fromEmail = settings.emailAddress?.trim();

      if (apiKey && fromEmail) {
        try {
          await this.provider.verifyKey(apiKey);
          await this.settings.update(companyId, { emailLastVerifiedAt: new Date() });
        } catch (verifyErr) {
          const msg = verifyErr instanceof Error ? verifyErr.message : "Resend API key verification failed";
          res.status(400).json({ success: false, error: msg });
          return;
        }
      } else if (!existing.resendApiKeyEncrypted && !keySent) {
        res.status(400).json({ success: false, error: "Resend API key is required" });
        return;
      }

      const refreshed = await this.settings.getOrCreate(companyId);
      res.status(200).json({ success: true, data: publicEmailPayload(refreshed) });
    } catch (error) {
      console.error("Error updating email settings:", error);
      res.status(500).json({ success: false, error: "Failed to update email settings" });
    }
  }

  /** POST /settings/email/test. A key and address sent are used for this one e-mail and not stored. */
  @Post(EMAIL_SETTINGS_TEST_ROUTE)
  async sendTest(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = emailSettingsTestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const stored = await this.settings.getOrCreate(companyId);
      const body = parsed.data;
      const storedKey = () => (stored.resendApiKeyEncrypted ? this.cipher.decrypt(stored.resendApiKeyEncrypted) : null);

      let sender: EmailSender | null = null;
      if (body.fromEmail && (body.apiKey || stored.resendApiKeyEncrypted)) {
        const apiKey = body.apiKey?.trim() || storedKey();
        if (apiKey) sender = { apiKey, fromEmail: body.fromEmail, fromName: body.fromName ?? stored.fromName };
      } else {
        const fromEmail = stored.emailAddress?.trim();
        const apiKey = storedKey();
        if (apiKey && fromEmail) sender = { apiKey, fromEmail, fromName: stored.fromName };
      }

      if (!sender) {
        res.status(400).json({ success: false, error: "Complete Resend settings (API key + from email) before sending a test email" });
        return;
      }

      const result = await this.provider.sendTest({ sender, to: body.to, subject: body.subject, message: body.message });
      await this.settings.update(companyId, { emailLastVerifiedAt: new Date() });

      res.status(200).json({ success: true, message: "Test email sent successfully", data: result });
    } catch (error) {
      console.error("Error testing email settings:", error);
      const msg = error instanceof Error ? error.message : "Failed to send test email";
      res.status(400).json({ success: false, error: msg });
    }
  }
}
