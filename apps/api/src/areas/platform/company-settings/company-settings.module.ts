import { Module, type DynamicModule } from "@nestjs/common";
import { CREDENTIAL_CIPHER, EMAIL_PROVIDER, EMAIL_SETTINGS, EMAIL_TEMPLATES, REQUEST_FAULTS, SMS_PROVIDER, SMS_SETTINGS, WHATSAPP_SETTINGS } from "./application/company-settings";
import { ALERT_SETTINGS, COMPANY_LOGO, DEMO_MESSAGES, DOCUMENT_SETTINGS } from "./application/company-settings-b";
import { PrismaEmailSettings, PrismaEmailTemplates, PrismaSmsSettings, PrismaWhatsAppSettings } from "./infrastructure/prisma-company-settings";
import { PrismaAlertSettings, PrismaDemoMessages, PrismaDocumentSettings, SpacesCompanyLogo } from "./infrastructure/prisma-company-settings-b";
import { HormuudSmsProvider, RequestFaultAlarm, ResendEmailProvider, SmsKeyCredentialCipher } from "./infrastructure/providers";
import { AlertSettingsController } from "./presentation/alert-settings.controller";
import { CompanyLogoController } from "./presentation/company-logo.controller";
import { DocumentSettingsController } from "./presentation/document-settings.controller";
import { EmailSettingsController } from "./presentation/email-settings.controller";
import { EmailTemplatesController } from "./presentation/email-templates.controller";
import { JobDemoController } from "./presentation/job-demo.controller";
import { SmsSettingsController } from "./presentation/sms-settings.controller";
import { WhatsAppSettingsController } from "./presentation/whatsapp-settings.controller";

/**
 * COMPANY SETTINGS (platform), on the admin mount: A, the e-mail, e-mail template, SMS and WhatsApp settings (issue #221,
 * P2-18), and B, the alert, document, job-demo and logo settings (issue #233, P2-19). Each controller gets its ports by token; the guard chain in front is the composition root's.
 */
@Module({})
export class CompanySettingsModule {
  static register(): DynamicModule {
    return {
      module: CompanySettingsModule,
      controllers: [
        EmailSettingsController,
        EmailTemplatesController,
        SmsSettingsController,
        WhatsAppSettingsController,
        AlertSettingsController,
        DocumentSettingsController,
        JobDemoController,
        CompanyLogoController,
      ],
      providers: [
        { provide: EMAIL_SETTINGS, useClass: PrismaEmailSettings },
        { provide: EMAIL_TEMPLATES, useClass: PrismaEmailTemplates },
        { provide: SMS_SETTINGS, useClass: PrismaSmsSettings },
        { provide: WHATSAPP_SETTINGS, useClass: PrismaWhatsAppSettings },
        { provide: CREDENTIAL_CIPHER, useClass: SmsKeyCredentialCipher },
        { provide: EMAIL_PROVIDER, useClass: ResendEmailProvider },
        { provide: SMS_PROVIDER, useClass: HormuudSmsProvider },
        { provide: REQUEST_FAULTS, useClass: RequestFaultAlarm },
        { provide: ALERT_SETTINGS, useClass: PrismaAlertSettings },
        { provide: DOCUMENT_SETTINGS, useClass: PrismaDocumentSettings },
        { provide: DEMO_MESSAGES, useClass: PrismaDemoMessages },
        { provide: COMPANY_LOGO, useClass: SpacesCompanyLogo },
      ],
    };
  }
}
