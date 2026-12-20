import { Module, type DynamicModule } from "@nestjs/common";
import { CREDENTIAL_CIPHER, EMAIL_PROVIDER, REQUEST_FAULTS, SMS_PROVIDER } from "@/areas/platform/company-settings/application/company-settings";
import { HormuudSmsProvider, RequestFaultAlarm, ResendEmailProvider, SmsKeyCredentialCipher } from "@/areas/platform/company-settings/infrastructure/providers";
import { PORTAL_DOCUMENTS, PORTAL_EMAIL, PORTAL_PROVIDERS, PORTAL_SMS, PORTAL_WHATSAPP } from "./application/portal-settings";
import { PrismaPortalDocuments, PrismaPortalEmail, PrismaPortalProviders, PrismaPortalSms, SessionPortalWhatsApp } from "./infrastructure/prisma-portal-settings";
import { PortalDocumentsController } from "./presentation/portal-documents.controller";
import { PortalEmailController } from "./presentation/portal-email.controller";
import { PortalProvidersController } from "./presentation/portal-providers.controller";
import { PortalSmsController } from "./presentation/portal-sms.controller";
import { PortalWhatsAppController } from "./presentation/portal-whatsapp.controller";

/**
 * THE UTILITY PORTAL'S SETTINGS (utility, issue #233, P2-19): the assigned providers, the active one, its rates, and its
 * e-mail, SMS, WhatsApp and document settings. The outside providers, the credential cipher and the alarm are Company
 * settings' own adapters. The guard chain in front is the composition root's.
 */
@Module({})
export class PortalSettingsModule {
  static register(): DynamicModule {
    return {
      module: PortalSettingsModule,
      controllers: [PortalProvidersController, PortalEmailController, PortalSmsController, PortalWhatsAppController, PortalDocumentsController],
      providers: [
        { provide: PORTAL_PROVIDERS, useClass: PrismaPortalProviders },
        { provide: PORTAL_EMAIL, useClass: PrismaPortalEmail },
        { provide: PORTAL_SMS, useClass: PrismaPortalSms },
        { provide: PORTAL_WHATSAPP, useClass: SessionPortalWhatsApp },
        { provide: PORTAL_DOCUMENTS, useClass: PrismaPortalDocuments },
        { provide: CREDENTIAL_CIPHER, useClass: SmsKeyCredentialCipher },
        { provide: EMAIL_PROVIDER, useClass: ResendEmailProvider },
        { provide: SMS_PROVIDER, useClass: HormuudSmsProvider },
        { provide: REQUEST_FAULTS, useClass: RequestFaultAlarm },
      ],
    };
  }
}
