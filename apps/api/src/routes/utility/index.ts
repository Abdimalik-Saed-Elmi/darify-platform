import { Router } from "express";
import { authenticate } from "@/middlewares/auth";
import { requireWritableCompany } from "@/middlewares/company-access";
import { checkRole } from "@/middlewares/roles";
import { UserRole } from "@prisma/client";

/**
 * ADR-060: every route of this portal is served by NestJS (src/routes/nest/binders/utility.ts, portal-settings.ts and reports.ts). The
 * guards stay, so that a path the portal does not have answers as it did: 401 to nobody and 403 to the wrong role, before the 404.
 */
const router = Router();

router.use(authenticate);
router.use(requireWritableCompany);
router.use(checkRole([UserRole.UTILITY_ADMIN]));

export default router;
