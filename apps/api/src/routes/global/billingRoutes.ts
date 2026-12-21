import { Router } from "express";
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
import { paySubscriptionWaafi, settlePlatformWaafiNotTaken } from "@/controller/global/billing/PlatformWaafiPayController";

const router = Router();

router.get("/billing", getCompaniesBilling);
router.get("/billing/settings", getBillingSettings);
router.put("/billing/settings", putBillingSettings);
router.post("/:id/assign-plan", assignPlanToCompany);
router.post("/:id/extend-membership", extendCompanyMembership);
router.get("/:id/memberships", getCompanyMemberships);
router.post("/:id/one-time-payment", recordOneTimePayment);
router.post("/:id/subscription-payment", createSubscriptionPaymentIntent);
router.post("/:id/payments/:paymentId/mark-paid", markSubscriptionPaymentPaid);
router.post("/:id/pay-subscription-waafi", paySubscriptionWaafi);
router.post("/:id/waafi-settle/:referenceId", settlePlatformWaafiNotTaken);

export default router;
