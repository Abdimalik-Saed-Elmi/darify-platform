import { Controller, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { smsSettingsPutSchema, smsSettingsSendTestSchema, smsSettingsTestSchema } from "@/validation/admin/setting/SmsSettingsValidation";
import { dlrSecretToStore, dlrWebhookUrl, dlrWebhookUrlWithoutSecret, type SmsSettingsRow } from "../domain/company-settings";
import { CREDENTIAL_CIPHER, SMS_PROVIDER, SMS_SETTINGS, type CredentialCipherPort, type SmsProviderPort, type SmsSettingsPort } from "../application/company-settings";
import { SMS_SETTINGS_ROUTE, SMS_SETTINGS_SEND_TEST_ROUTE, SMS_SETTINGS_TEST_ROUTE } from "./company-settings.routes";

/** The API's public address, for the delivery-report URL given to the SMS provider. */
function publicWebhookBase(): string {
  return process.env.API_PUBLIC_URL?.replace(/\/$/, "") || process.env.APP_URL?.replace(/\/$/, "") || "";
}

/**
 * A COMPANY'S SMS SETTINGS ON NESTJS (issue #221, P2-18), which SmsSettingsController.ts served on Express: each handler
 * transcribed, the same checks in the same order (Phase 2 preserves Express behaviour). The password is never answered.
 */
@Controller()
export class SmsSettingsController {
  constructor(
    @Inject(SMS_SETTINGS) private readonly settings: SmsSettingsPort,
    @Inject(CREDENTIAL_CIPHER) private readonly cipher: CredentialCipherPort,
    @Inject(SMS_PROVIDER) private readonly provider: SmsProviderPort,
  ) {}

  /** The credentials sent, or the stored ones when either is missing; null when there are none to fall back on. */
  private credentials(sent: { username?: string; apiPassword?: string }, existing: SmsSettingsRow | null): { username: string; password: string } | null {
    const username = sent.username?.trim();
    if (username && sent.apiPassword) return { username, password: sent.apiPassword };
    if (!existing?.apiPasswordEncrypted || !this.cipher.isConfigured()) return null;
    return { username: existing.username, password: this.cipher.decrypt(existing.apiPasswordEncrypted) };
  }

  /** GET /settings/sms. */
  @Get(SMS_SETTINGS_ROUTE)
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const row = await this.settings.find(companyId);
      if (!row) {
        res.status(200).json({
          success: true,
          data: {
            configured: false,
            cryptoConfigured: this.cipher.isConfigured(),
            username: null,
            senderId: null,
            hasPassword: false,
            lastVerifiedAt: null,
            dlrWebhookSecret: null,
            dlrWebhookUrlHint: null,
          },
        });
        return;
      }

      const base = publicWebhookBase();
      res.status(200).json({
        success: true,
        data: {
          configured: true,
          cryptoConfigured: this.cipher.isConfigured(),
          username: row.username,
          senderId: row.senderId,
          hasPassword: !!row.apiPasswordEncrypted,
          lastVerifiedAt: row.lastVerifiedAt?.toISOString() ?? null,
          dlrWebhookSecretSet: !!row.dlrWebhookSecret,
          dlrWebhookUrlHint: dlrWebhookUrl(base, row.dlrWebhookSecret || "") ?? dlrWebhookUrlWithoutSecret(base),
        },
      });
    } catch (error) {
      console.error("getSmsSettings", error);
      res.status(500).json({ success: false, error: "Failed to fetch SMS settings" });
    }
  }

  /** PUT /settings/sms. The credentials are checked with the provider before anything is written. */
  @Put(SMS_SETTINGS_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      if (!this.cipher.isConfigured()) {
        res.status(503).json({ success: false, error: "SMS_CREDENTIALS_KEY is not set on the server; cannot store Hormuud credentials securely." });
        return;
      }

      const parsed = smsSettingsPutSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const body = parsed.data;
      const existing = await this.settings.find(companyId);
      const username = body.username ?? existing?.username;
      const senderId = body.senderId ?? existing?.senderId;

      if (!username?.trim()) {
        res.status(400).json({ success: false, error: "username is required" });
        return;
      }
      if (!senderId?.trim()) {
        res.status(400).json({ success: false, error: "senderId is required" });
        return;
      }

      let password: string;
      if (body.apiPassword !== undefined && body.apiPassword.length > 0) {
        password = body.apiPassword;
      } else if (!existing?.apiPasswordEncrypted) {
        res.status(400).json({ success: false, error: "apiPassword is required for initial setup" });
        return;
      } else {
        password = this.cipher.decrypt(existing.apiPasswordEncrypted);
      }

      await this.provider.checkCredentials(username.trim(), password);

      const apiPasswordEncrypted = this.cipher.encrypt(password);
      let dlrWebhookSecret = dlrSecretToStore(existing?.dlrWebhookSecret ?? null, body.dlrWebhookSecret);
      if (!dlrWebhookSecret && !existing) dlrWebhookSecret = this.cipher.newWebhookSecret();

      const data = { username: username.trim(), apiPasswordEncrypted, senderId: senderId.trim(), dlrWebhookSecret, lastVerifiedAt: new Date() };
      const saved = existing ? await this.settings.update(companyId, data) : await this.settings.create(companyId, data);

      res.status(200).json({
        success: true,
        data: {
          configured: true,
          username: saved.username,
          senderId: saved.senderId,
          hasPassword: true,
          lastVerifiedAt: saved.lastVerifiedAt?.toISOString() ?? null,
          dlrWebhookSecretSet: !!saved.dlrWebhookSecret,
          dlrWebhookUrlHint: dlrWebhookUrl(publicWebhookBase(), saved.dlrWebhookSecret || ""),
        },
      });
    } catch (error) {
      console.error("putSmsSettings", error);
      const msg = error instanceof Error ? error.message : "Failed to save SMS settings";
      res.status(500).json({ success: false, error: msg });
    }
  }

  /** POST /settings/sms/test. Asks the provider for a token; writes nothing. */
  @Post(SMS_SETTINGS_TEST_ROUTE)
  async testConnection(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = smsSettingsTestSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const using = this.credentials(parsed.data, await this.settings.find(companyId));
      if (!using) {
        res.status(400).json({ success: false, error: "Provide username and apiPassword, or save credentials first with SMS_CREDENTIALS_KEY set." });
        return;
      }
      if (!using.username || !using.password) {
        res.status(400).json({ success: false, error: "username and apiPassword are required" });
        return;
      }

      const { expiresInSec } = await this.provider.checkCredentials(using.username, using.password);
      res.status(200).json({
        success: true,
        message: "Connection OK — Hormuud token issued successfully.",
        data: { provider: "hormuud", expiresInSec: expiresInSec ?? null },
      });
    } catch (error) {
      console.error("postSmsSettingsTest", error);
      const msg = error instanceof Error ? error.message : "Hormuud connection failed";
      res.status(400).json({ success: false, error: msg });
    }
  }

  /** POST /settings/sms/send-test. Sends one SMS from the stored sender id; writes nothing. */
  @Post(SMS_SETTINGS_SEND_TEST_ROUTE)
  async sendTest(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = smsSettingsSendTestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const existing = await this.settings.find(companyId);
      const using = this.credentials(parsed.data, existing);
      if (!using) {
        res.status(400).json({ success: false, error: "Save SMS credentials first or provide username and apiPassword." });
        return;
      }

      const mobile = this.provider.normalizePhone(parsed.data.toPhone);
      if (!mobile) {
        res.status(400).json({ success: false, error: "Invalid phone number" });
        return;
      }

      const senderId = existing?.senderId;
      if (!senderId?.trim()) {
        res.status(400).json({ success: false, error: "Sender ID is required — save SMS settings first." });
        return;
      }

      await this.provider.send({ ...using, mobile, message: parsed.data.message, senderid: senderId.trim(), refid: `test-${Date.now()}` });
      res.status(200).json({ success: true, message: "Test SMS submitted to Hormuud API" });
    } catch (error) {
      console.error("postSmsSettingsSendTest", error);
      const msg = error instanceof Error ? error.message : "Failed to send test SMS";
      res.status(400).json({ success: false, error: msg });
    }
  }
}
