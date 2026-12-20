import { Controller, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { z } from "zod";
import { CREDENTIAL_CIPHER, SMS_PROVIDER, type CredentialCipherPort, type SmsProviderPort } from "@/areas/platform/company-settings/application/company-settings";
import { dlrSecretToStore, dlrWebhookUrl, dlrWebhookUrlWithoutSecret } from "@/areas/platform/company-settings/domain/company-settings";
import { publicWebhookBase } from "@/areas/platform/company-settings/presentation/public-webhook-base";
import { smsSettingsPutSchema, smsSettingsSendTestSchema, smsSettingsTestSchema } from "@/validation/admin/setting/SmsSettingsValidation";
import { PORTAL_PROVIDERS, PORTAL_SMS, type PortalProvidersPort, type PortalSmsPort, type PortalSmsRow } from "../application/portal-settings";
import { integrationMeta, needsOwnSettings, ownSettingsFirst, type ProviderIntegration } from "../domain/portal-settings";
import { NO_REVERT, integrationOrRespond } from "./portal-request";
import { PORTAL_SMS_ROUTE, PORTAL_SMS_SEND_TEST_ROUTE, PORTAL_SMS_TEST_ROUTE } from "./portal-settings.routes";

const putSchema = smsSettingsPutSchema.extend({ useCompanyDefaults: z.boolean().optional() });

/**
 * A UTILITY PROVIDER'S SMS SETTINGS ON NESTJS (issue #233, P2-19), which UtilitySmsSettingsController.ts served on Express:
 * each handler transcribed, the same checks in the same order (Phase 2 preserves Express behaviour).
 */
@Controller()
export class PortalSmsController {
  constructor(
    @Inject(PORTAL_PROVIDERS) private readonly providers: PortalProvidersPort,
    @Inject(PORTAL_SMS) private readonly settings: PortalSmsPort,
    @Inject(CREDENTIAL_CIPHER) private readonly cipher: CredentialCipherPort,
    @Inject(SMS_PROVIDER) private readonly provider: SmsProviderPort,
  ) {}

  /** What the screen is answered: never the password, only whether one is stored. `webhookSecret` is the one its address holds. */
  private shown(row: PortalSmsRow | null, webhookSecret: string | null = row?.dlrWebhookSecret ?? null) {
    const base = publicWebhookBase();
    return {
      configured: Boolean(row),
      cryptoConfigured: this.cipher.isConfigured(),
      username: row?.username ?? null,
      senderId: row?.senderId ?? null,
      hasPassword: !!row?.apiPasswordEncrypted,
      lastVerifiedAt: row?.lastVerifiedAt?.toISOString() ?? null,
      dlrWebhookSecretSet: !!row?.dlrWebhookSecret,
      dlrWebhookUrlHint: row ? (dlrWebhookUrl(base, webhookSecret || "") ?? dlrWebhookUrlWithoutSecret(base)) : null,
    };
  }

  /** The property company's row as its own service is shown it: the webhook address without the Company's secret. */
  private shownCompany(row: PortalSmsRow | null) {
    return this.shown(row, null);
  }

  /**
   * The credentials a test uses: the pair sent, else the provider's own, else (the Company's own service with no row of its
   * own) the property company's. An outside provider with no row is refused before this is asked.
   */
  private async credentials(of: ProviderIntegration, own: PortalSmsRow | null, sent: { username?: string; apiPassword?: string }): Promise<{ username: string; password: string; senderId: string } | null> {
    const username = sent.username?.trim();
    const password = sent.apiPassword;

    if (own) {
      if (username && password) return { username, password, senderId: own.senderId };
      if (!own.apiPasswordEncrypted || !this.cipher.isConfigured()) return null;
      return { username: own.username, password: this.cipher.decrypt(own.apiPasswordEncrypted), senderId: own.senderId };
    }

    const company = await this.settings.ofCompany(of.parentCompanyId);
    if (!company?.apiPasswordEncrypted) return null;
    if (username && password) return { username, password, senderId: company.senderId };
    return { username: company.username, password: this.cipher.decrypt(company.apiPasswordEncrypted), senderId: company.senderId };
  }

  /** GET /settings/sms. */
  @Get(PORTAL_SMS_ROUTE)
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const of = await integrationOrRespond(this.providers, req, res);
      if (!of) return;

      const own = await this.settings.find(of.utilityCompanyId);
      const company = await this.settings.ofCompany(of.parentCompanyId);
      const meta = integrationMeta(of, Boolean(own));
      const shown = !own && of.isOwnCompanyUtility ? this.shownCompany(company) : this.shown(own);
      res.status(200).json({ success: true, data: { ...shown, ...meta, readOnly: meta.useCompanyDefaults } });
    } catch (error) {
      console.error("getUtilitySmsSettings", error);
      res.status(500).json({ success: false, error: "Failed to fetch SMS settings" });
    }
  }

  /** PUT /settings/sms. Saved once the provider accepts the credentials. { useCompanyDefaults: true } removes the own row. */
  @Put(PORTAL_SMS_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    const refuse = (error: unknown): void => {
      res.status(400).json({ success: false, error });
    };
    try {
      const of = await integrationOrRespond(this.providers, req, res);
      if (!of) return;

      if (!this.cipher.isConfigured()) {
        res.status(503).json({ success: false, error: "SMS_CREDENTIALS_KEY is not set on the server; cannot store Hormuud credentials securely." });
        return;
      }

      const parsed = putSchema.safeParse(req.body);
      if (!parsed.success) return refuse(parsed.error.flatten().fieldErrors);
      const body = parsed.data;

      if (body.useCompanyDefaults === true) {
        if (!of.isOwnCompanyUtility) return refuse(NO_REVERT);
        await this.settings.remove(of.utilityCompanyId);
        const company = await this.settings.ofCompany(of.parentCompanyId);
        res.status(200).json({
          success: true,
          data: { ...this.shownCompany(company), ...integrationMeta(of, false), readOnly: true },
          message: "Reverted to property company SMS settings",
        });
        return;
      }

      const existing = await this.settings.find(of.utilityCompanyId);
      const username = (body.username ?? existing?.username)?.trim();
      const senderId = (body.senderId ?? existing?.senderId)?.trim();
      if (!username) return refuse("username is required");
      if (!senderId) return refuse("senderId is required");

      let password = body.apiPassword;
      if (!password) {
        if (!existing?.apiPasswordEncrypted) return refuse("apiPassword is required for initial setup");
        password = this.cipher.decrypt(existing.apiPasswordEncrypted);
      }

      await this.provider.checkCredentials(username, password);

      const apiPasswordEncrypted = this.cipher.encrypt(password);
      let dlrWebhookSecret = dlrSecretToStore(existing?.dlrWebhookSecret ?? null, body.dlrWebhookSecret);
      if (!dlrWebhookSecret && !existing) dlrWebhookSecret = this.cipher.newWebhookSecret();

      const row: PortalSmsRow = { username, apiPasswordEncrypted, senderId, dlrWebhookSecret, lastVerifiedAt: new Date() };
      const saved = existing ? await this.settings.update(of.utilityCompanyId, row) : await this.settings.create(of.utilityCompanyId, row);

      res.status(200).json({ success: true, data: { ...this.shown(saved), ...integrationMeta(of, true), readOnly: false } });
    } catch (error) {
      console.error("putUtilitySmsSettings", error);
      const msg = error instanceof Error ? error.message : "Failed to save SMS settings";
      res.status(500).json({ success: false, error: msg });
    }
  }

  /** POST /settings/sms/test: asks the provider for a token. Sends nothing. An outside provider with no row may check the pair it sends. */
  @Post(PORTAL_SMS_TEST_ROUTE)
  async test(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const of = await integrationOrRespond(this.providers, req, res);
      if (!of) return;

      const parsed = smsSettingsTestSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const own = await this.settings.find(of.utilityCompanyId);
      const { username, apiPassword } = parsed.data;
      let auth: { username: string; password: string } | null;
      if (needsOwnSettings(of, own)) {
        if (!username || !apiPassword) {
          res.status(400).json({ success: false, error: ownSettingsFirst("SMS") });
          return;
        }
        auth = { username, password: apiPassword };
      } else {
        auth = await this.credentials(of, own, parsed.data);
      }
      if (!auth) {
        res.status(400).json({ success: false, error: "Provide username and apiPassword, or configure SMS on the property company first." });
        return;
      }

      const token = await this.provider.checkCredentials(auth.username, auth.password);
      res.status(200).json({
        success: true,
        message: "Connection OK — Hormuud token issued successfully.",
        data: { provider: "hormuud", expiresInSec: token.expiresInSec ?? null },
      });
    } catch (error) {
      console.error("postUtilitySmsSettingsTest", error);
      const msg = error instanceof Error ? error.message : "Hormuud connection failed";
      res.status(400).json({ success: false, error: msg });
    }
  }

  /** POST /settings/sms/send-test. An outside provider with no row of its own is refused, a pair sent or not: it has no sender id. */
  @Post(PORTAL_SMS_SEND_TEST_ROUTE)
  async sendTest(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const of = await integrationOrRespond(this.providers, req, res);
      if (!of) return;

      const parsed = smsSettingsSendTestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const own = await this.settings.find(of.utilityCompanyId);
      if (needsOwnSettings(of, own)) {
        res.status(400).json({ success: false, error: ownSettingsFirst("SMS") });
        return;
      }
      const auth = await this.credentials(of, own, parsed.data);
      if (!auth) {
        res.status(400).json({ success: false, error: "Save SMS credentials first or configure them on the property company." });
        return;
      }

      const mobile = this.provider.normalizePhone(parsed.data.toPhone);
      if (!mobile) {
        res.status(400).json({ success: false, error: "Invalid phone number" });
        return;
      }

      await this.provider.send({ username: auth.username, password: auth.password, mobile, message: parsed.data.message, senderid: auth.senderId.trim(), refid: `test-${Date.now()}` });
      res.status(200).json({ success: true, message: "Test SMS submitted to Hormuud API" });
    } catch (error) {
      console.error("postUtilitySmsSettingsSendTest", error);
      const msg = error instanceof Error ? error.message : "Failed to send test SMS";
      res.status(400).json({ success: false, error: msg });
    }
  }
}
