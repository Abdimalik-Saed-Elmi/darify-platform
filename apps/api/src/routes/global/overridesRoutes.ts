import { Router } from "express";
import {
  getCompanyBilling,
  getCompanyOverrides,
  postCompanyOverride,
  postRevokeOverride,
} from "@/controller/global/subscription/OverridesController";

/**
 * Item 3: an override is granted and revoked, never edited (the owner, PLATFORM.md section 2), so
 * there is no PUT here at all.
 */
const router = Router();

router.get("/:companyId/overrides", getCompanyOverrides);
router.post("/:companyId/overrides", postCompanyOverride);
router.get("/:companyId/billing", getCompanyBilling);
router.post("/overrides/:overrideId/revoke", postRevokeOverride);

export default router;
