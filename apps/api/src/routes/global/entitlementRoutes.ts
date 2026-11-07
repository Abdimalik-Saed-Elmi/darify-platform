import { Router } from "express";
import { getCompanyEntitlements, putCompanyEntitlement } from "@/areas/platform/entitlements/entitlement.controller";

/**
 * Brief 9 SW: platform staff's Entitlement switches (Phase 0 step 12; ADR-027, ADR-043), under
 * /global/entitlements (authenticate, GLOBAL_ADMIN). The only HTTP path that writes an Entitlement.
 */
const router = Router();

router.get("/companies/:companyId", getCompanyEntitlements);
router.put("/companies/:companyId/:capability", putCompanyEntitlement);

export default router;
