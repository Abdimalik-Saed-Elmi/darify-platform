import { Module, type DynamicModule } from "@nestjs/common";
import {
  assignPlanToCompany,
  createSubscriptionPaymentIntent,
  extendCompanyMembership,
  getBillingSettings,
  getCompaniesBilling,
  getCompanyMemberships,
  markSubscriptionPaymentPaid,
  putBillingSettings,
  recordOneTimePayment,
} from "@/controller/global/billing/MembershipController";
import { exportPaymentsCsv, getPaymentById, listPayments } from "@/controller/global/billing/PaymentsController";
import { paySubscriptionWaafi, settlePlatformWaafiNotTaken } from "@/controller/global/billing/PlatformWaafiPayController";
import { COMPANY_BILLING_HANDLERS, PLATFORM_PAYMENTS_HANDLERS, type CompanyBillingHandlers, type PlatformPaymentsHandlers } from "./application/company-billing";
import { CompanyBillingController } from "./presentation/company-billing.controller";
import { PlatformPaymentsController } from "./presentation/platform-payments.controller";

/** The handlers, bound to the ports by token. */
const billing = {
  getCompaniesBilling,
  getBillingSettings,
  putBillingSettings,
  assignPlanToCompany,
  extendCompanyMembership,
  getCompanyMemberships,
  recordOneTimePayment,
  createSubscriptionPaymentIntent,
  markSubscriptionPaymentPaid,
  paySubscriptionWaafi,
  settlePlatformWaafiNotTaken,
} as unknown as CompanyBillingHandlers;
const payments = { listPayments, exportPaymentsCsv, getPaymentById } as unknown as PlatformPaymentsHandlers;

/** WHAT THE PLATFORM BILLS A COMPANY (billing). It registers the routes and nothing in front of them: the guard chain is the composition root's. */
@Module({})
export class CompanyBillingModule {
  static register(): DynamicModule {
    return {
      module: CompanyBillingModule,
      controllers: [CompanyBillingController, PlatformPaymentsController],
      providers: [
        { provide: COMPANY_BILLING_HANDLERS, useValue: billing },
        { provide: PLATFORM_PAYMENTS_HANDLERS, useValue: payments },
      ],
    };
  }
}
