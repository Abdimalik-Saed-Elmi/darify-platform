import { Controller, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import {
  assignPlanSchema,
  billingSettingsSchema,
  extendMembershipSchema,
  oneTimePaymentSchema,
  paySubscriptionWaafiSchema,
} from "@/validation/global/subscription/SubscriptionValidation";
import { COMPANY_BILLING_HANDLERS, type CompanyBillingHandlers } from "../application/company-billing";
import {
  BILLING_SETTINGS_ROUTE,
  COMPANIES_BILLING_ROUTE,
  COMPANY_ASSIGN_PLAN_ROUTE,
  COMPANY_EXTEND_MEMBERSHIP_ROUTE,
  COMPANY_MEMBERSHIPS_ROUTE,
  COMPANY_ONE_TIME_PAYMENT_ROUTE,
  COMPANY_PAYMENT_MARK_PAID_ROUTE,
  COMPANY_PAY_SUBSCRIPTION_WAAFI_ROUTE,
  COMPANY_SUBSCRIPTION_PAYMENT_ROUTE,
  COMPANY_WAAFI_SETTLE_ROUTE,
} from "./company-billing.routes";

/** WHAT THE PLATFORM BILLS A COMPANY, ON NESTJS (ADR-060): every route of billingRoutes.ts, which is deleted, in its order. */
@Controller()
export class CompanyBillingController {
  constructor(@Inject(COMPANY_BILLING_HANDLERS) private readonly handlers: CompanyBillingHandlers) {}

  /** GET /global/companies/billing (getCompaniesBilling). */
  @Get(COMPANIES_BILLING_ROUTE)
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompaniesBilling(req as never, res as never);
  }

  /** GET /global/companies/billing/settings (getBillingSettings). */
  @Get(BILLING_SETTINGS_ROUTE)
  settings(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getBillingSettings(req as never, res as never);
  }

  /** PUT /global/companies/billing/settings (putBillingSettings). */
  @Input({ body: billingSettingsSchema })
  @Put(BILLING_SETTINGS_ROUTE)
  saveSettings(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.putBillingSettings(req as never, res as never);
  }

  /** POST /global/companies/:id/assign-plan (assignPlanToCompany). */
  @Input({ body: assignPlanSchema })
  @Post(COMPANY_ASSIGN_PLAN_ROUTE)
  assignPlan(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.assignPlanToCompany(req as never, res as never);
  }

  /** POST /global/companies/:id/extend-membership (extendCompanyMembership). */
  @Input({ body: extendMembershipSchema })
  @Post(COMPANY_EXTEND_MEMBERSHIP_ROUTE)
  extendMembership(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.extendCompanyMembership(req as never, res as never);
  }

  /** GET /global/companies/:id/memberships (getCompanyMemberships). */
  @Get(COMPANY_MEMBERSHIPS_ROUTE)
  memberships(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyMemberships(req as never, res as never);
  }

  /** POST /global/companies/:id/one-time-payment (recordOneTimePayment). */
  @Input({ body: oneTimePaymentSchema })
  @Post(COMPANY_ONE_TIME_PAYMENT_ROUTE)
  oneTimePayment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.recordOneTimePayment(req as never, res as never);
  }

  /** POST /global/companies/:id/subscription-payment (createSubscriptionPaymentIntent). */
  @Post(COMPANY_SUBSCRIPTION_PAYMENT_ROUTE)
  subscriptionPayment(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createSubscriptionPaymentIntent(req as never, res as never);
  }

  /** POST /global/companies/:id/payments/:paymentId/mark-paid (markSubscriptionPaymentPaid). */
  @Post(COMPANY_PAYMENT_MARK_PAID_ROUTE)
  markPaid(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.markSubscriptionPaymentPaid(req as never, res as never);
  }

  /** POST /global/companies/:id/pay-subscription-waafi (paySubscriptionWaafi). */
  @Input({ body: paySubscriptionWaafiSchema })
  @Post(COMPANY_PAY_SUBSCRIPTION_WAAFI_ROUTE)
  payByWaafi(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.paySubscriptionWaafi(req as never, res as never);
  }

  /** POST /global/companies/:id/waafi-settle/:referenceId (settlePlatformWaafiNotTaken). */
  @Post(COMPANY_WAAFI_SETTLE_ROUTE)
  settleWaafi(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.settlePlatformWaafiNotTaken(req as never, res as never);
  }
}
