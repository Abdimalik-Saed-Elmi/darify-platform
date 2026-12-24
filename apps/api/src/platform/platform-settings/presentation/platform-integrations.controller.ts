import { Controller, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { emailSettingsPutSchema, emailSettingsTestSchema } from "@/validation/admin/setting/EmailSettingsValidation";
import { smsSettingsPutSchema, smsSettingsSendTestSchema, smsSettingsTestSchema } from "@/validation/admin/setting/SmsSettingsValidation";
import { whatsAppSettingsSendTestSchema, whatsAppWebEnabledSchema } from "@/validation/admin/setting/WhatsAppSettingsValidation";
import { PLATFORM_INTEGRATIONS_HANDLERS, type PlatformIntegrationsHandlers } from "../application/platform-integrations";
import * as R from "./platform-integrations.routes";

/** THE PLATFORM'S E-MAIL, SMS AND WHATSAPP SETTINGS ON NESTJS (ADR-060): their routes of integrationSettingsRoutes.ts, which is deleted. */
@Controller()
export class PlatformIntegrationsController {
  constructor(@Inject(PLATFORM_INTEGRATIONS_HANDLERS) private readonly handlers: PlatformIntegrationsHandlers) {}

  /** GET /global/settings/integrations/email (getPlatformEmailSettings). */
  @Get(R.PLATFORM_EMAIL_ROUTE)
  email(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPlatformEmailSettings(req as never, res as never);
  }

  /** PUT /global/settings/integrations/email (putPlatformEmailSettings). */
  @Input({ body: emailSettingsPutSchema })
  @Put(R.PLATFORM_EMAIL_ROUTE)
  saveEmail(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.putPlatformEmailSettings(req as never, res as never);
  }

  /** POST /global/settings/integrations/email/test (postPlatformEmailTest). */
  @Input({ body: emailSettingsTestSchema })
  @Post(R.PLATFORM_EMAIL_TEST_ROUTE)
  testEmail(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postPlatformEmailTest(req as never, res as never);
  }

  /** GET /global/settings/integrations/sms (getPlatformSmsSettings). */
  @Get(R.PLATFORM_SMS_ROUTE)
  sms(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPlatformSmsSettings(req as never, res as never);
  }

  /** PUT /global/settings/integrations/sms (putPlatformSmsSettings). */
  @Input({ body: smsSettingsPutSchema })
  @Put(R.PLATFORM_SMS_ROUTE)
  saveSms(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.putPlatformSmsSettings(req as never, res as never);
  }

  /** POST /global/settings/integrations/sms/test (postPlatformSmsTest). */
  @Input({ body: smsSettingsTestSchema })
  @Post(R.PLATFORM_SMS_TEST_ROUTE)
  testSms(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postPlatformSmsTest(req as never, res as never);
  }

  /** POST /global/settings/integrations/sms/send-test (postPlatformSmsSendTest). */
  @Input({ body: smsSettingsSendTestSchema })
  @Post(R.PLATFORM_SMS_SEND_TEST_ROUTE)
  sendTestSms(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postPlatformSmsSendTest(req as never, res as never);
  }

  /** GET /global/settings/integrations/whatsapp (getPlatformWhatsAppSettings). */
  @Get(R.PLATFORM_WHATSAPP_ROUTE)
  whatsapp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getPlatformWhatsAppSettings(req as never, res as never);
  }

  /** PUT /global/settings/integrations/whatsapp (putPlatformWhatsAppSettings). */
  @Input({ body: whatsAppWebEnabledSchema })
  @Put(R.PLATFORM_WHATSAPP_ROUTE)
  saveWhatsapp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.putPlatformWhatsAppSettings(req as never, res as never);
  }

  /** POST /global/settings/integrations/whatsapp/web/connect (postPlatformWhatsAppWebConnect). */
  @Post(R.PLATFORM_WHATSAPP_CONNECT_ROUTE)
  connectWhatsapp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postPlatformWhatsAppWebConnect(req as never, res as never);
  }

  /** POST /global/settings/integrations/whatsapp/web/disconnect (postPlatformWhatsAppWebDisconnect). */
  @Post(R.PLATFORM_WHATSAPP_DISCONNECT_ROUTE)
  disconnectWhatsapp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postPlatformWhatsAppWebDisconnect(req as never, res as never);
  }

  /** POST /global/settings/integrations/whatsapp/send-test (postPlatformWhatsAppSendTest). */
  @Input({ body: whatsAppSettingsSendTestSchema })
  @Post(R.PLATFORM_WHATSAPP_SEND_TEST_ROUTE)
  sendTestWhatsapp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postPlatformWhatsAppSendTest(req as never, res as never);
  }
}
