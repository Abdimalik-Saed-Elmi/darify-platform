import { Module, type DynamicModule } from "@nestjs/common";
import { getLeaseTermsSettings, updateLeaseTermsSettings } from "@/controller/admin/lease/LeaseTermsSettingsController";
import { LEASE_TERMS_HANDLERS, type LeaseTermsHandlers } from "./application/lease-terms";
import { LeaseTermsController } from "./presentation/lease-terms.controller";

/** The handlers, bound to the port by token. */
export const leaseTermsHandlers: LeaseTermsHandlers = {
  getLeaseTermsSettings,
  updateLeaseTermsSettings,
} as unknown as LeaseTermsHandlers;

/** A COMPANY'S LEASE TERMS (pm: the minimum lease length is a pm rule). It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class LeaseTermsModule {
  static register(): DynamicModule {
    return {
      module: LeaseTermsModule,
      controllers: [LeaseTermsController],
      providers: [{ provide: LEASE_TERMS_HANDLERS, useValue: leaseTermsHandlers }],
    };
  }
}
