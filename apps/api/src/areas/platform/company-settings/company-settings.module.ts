import { Module, type DynamicModule } from "@nestjs/common";
import { CREDENTIAL_CIPHER, EMAIL_PROVIDER, EMAIL_SETTINGS, EMAIL_TEMPLATES, REQUEST_FAULTS, SMS_PROVIDER, SMS_SETTINGS, WHATSAPP_SETTINGS } from "./application/company-settings";
import { PrismaEmailSettings, PrismaEmailTemplates, PrismaSmsSettings, PrismaWhatsAppSettings } from "./infrastructure/prisma-company-settings";
import { HormuudSmsProvider, RequestFaultAlarm, ResendEmailProvider, SmsKeyCredentialCipher } from "./infrastructure/providers";
import { EmailSettingsController } from "./presentation/email-settings.controller";
import { EmailTemplatesController } from "./presentation/email-templates.controller";
import { SmsSettingsController } from "./presentation/sms-settings.controller";
import { WhatsAppSettingsController } from "./presentation/whatsapp-settings.controller";

/**
 * COMPANY SETTINGS A (platform, issue #221, P2-18): the e-mail, e-mail template, SMS and WhatsApp settings routes of the
 * admin mount. Each controller gets its ports by token; the guard chain in front is the composition root's.
 */
@Module({})
export class CompanySettingsModule {
  static register(): DynamicModule {
    return {
      module: CompanySettingsModule,
      controllers: [EmailSettingsController, EmailTemplatesController, SmsSettingsController, WhatsAppSettingsController],
      providers: [
        { provide: EMAIL_SETTINGS, useClass: PrismaEmailSettings },
        { provide: EMAIL_TEMPLATES, useClass: PrismaEmailTemplates },
        { provide: SMS_SETTINGS, useClass: PrismaSmsSettings },
        { provide: WHATSAPP_SETTINGS, useClass: PrismaWhatsAppSettings },
        { provide: CREDENTIAL_CIPHER, useClass: SmsKeyCredentialCipher },
        { provide: EMAIL_PROVIDER, useClass: ResendEmailProvider },
        { provide: SMS_PROVIDER, useClass: HormuudSmsProvider },
        { provide: REQUEST_FAULTS, useClass: RequestFaultAlarm },
      ],
    };
  }
}
