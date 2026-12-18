import { Router } from "express";
import automationRoutes from "./automation.Routes";
// brief 14 D
import leaseTermsRoutes from "./lease-terms.Routes";
import waafipayRoutes from "./waafipay.Routes";
import companyProfileRoutes from "./company-profile.Routes";

const router = Router();

router.use("/company-profile", companyProfileRoutes);
// /email, /email-templates, /sms and /whatsapp: #221 (P2-18) - on NestJS (src/areas/platform/company-settings, bound by
// src/routes/nest/binders/company-settings.ts).
// /notifications, /pdf, /job-demo and /company-profile/logo: #233 (P2-19) - the same module, bound by
// src/routes/nest/binders/portal-settings.ts.
router.use("/automation", automationRoutes);
// brief 14 D: the minimum lease length
router.use("/lease-terms", leaseTermsRoutes);
router.use("/waafipay", waafipayRoutes);

export default router;
