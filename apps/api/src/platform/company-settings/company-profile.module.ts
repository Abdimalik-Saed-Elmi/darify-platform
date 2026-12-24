import { Module, type DynamicModule } from "@nestjs/common";
import { getAutomationSettings, updateAutomationSettings } from "@/controller/admin/setting/AutomationSettingsController";
import { getCompanyProfile, getCompanyTimeZoneOptions, makeUpdateCompanyProfile } from "@/controller/admin/setting/CompanyProfileController";
import type { CompanyTimeZonePorts } from "@/platform/company-time-zone";
import { COMPANY_PROFILE_HANDLERS, type CompanyProfileHandlers } from "./application/company-profile";
import { CompanyProfileController } from "./presentation/company-profile.controller";

/** The handlers, bound to the port by token. The profile's save asks `ports` whether the Company has posted, which locks its time zone. */
export const companyProfileHandlers = (ports: CompanyTimeZonePorts): CompanyProfileHandlers =>
  ({
    getCompanyProfile,
    getCompanyTimeZoneOptions,
    updateCompanyProfile: makeUpdateCompanyProfile(ports),
    getAutomationSettings,
    updateAutomationSettings,
  }) as unknown as CompanyProfileHandlers;

/**
 * A COMPANY'S PROFILE AND AUTOMATION SETTINGS (platform). It registers the routes and nothing in front of them. Platform may not
 * read books, so the composition root hands in the time zone lock's ports, as it did to the Express router.
 */
@Module({})
export class CompanyProfileModule {
  static register(ports: CompanyTimeZonePorts): DynamicModule {
    return {
      module: CompanyProfileModule,
      controllers: [CompanyProfileController],
      providers: [{ provide: COMPANY_PROFILE_HANDLERS, useValue: companyProfileHandlers(ports) }],
    };
  }
}
