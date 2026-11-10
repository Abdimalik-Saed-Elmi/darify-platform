import { Router } from "express";
import { getModuleAccess, putUserModuleAccess } from "@/areas/platform/entitlements/entitlement.controller";

/**
 * Brief 9 SW: the Company administrator's module access (layer 2), under /admin/module-access
 * (authenticate, writable Company, ADMIN). It grants and revokes Modules for the Company's own users
 * within what the Company is entitled to. There is deliberately no route here that writes an
 * Entitlement: that is platform staff's (ADR-027; R7-SW-1).
 */
const router = Router();

router.get("/", getModuleAccess);
router.put("/users/:userId/:capability", putUserModuleAccess);

export default router;
