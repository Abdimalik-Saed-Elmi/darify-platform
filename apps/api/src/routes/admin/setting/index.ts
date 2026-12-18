import { Router } from "express";
import notificationRoutes from "./notifications.Routes";
import automationRoutes from "./automation.Routes";
// brief 14 D
import leaseTermsRoutes from "./lease-terms.Routes";
import pdfRoutes from "./pdf.Routes";
import waafipayRoutes from "./waafipay.Routes";
import companyProfileRoutes from "./company-profile.Routes";
// TEMP — remove later (job-demo)
import jobDemoRoutes from "./job-demo.Routes";

const router = Router();

router.use("/company-profile", companyProfileRoutes);
router.use("/notifications", notificationRoutes);
// /email, /email-templates, /sms and /whatsapp: #221 (P2-18) - on NestJS (src/areas/platform/company-settings, bound by
// src/routes/nest/binders/company-settings.ts).
router.use("/automation", automationRoutes);
// brief 14 D: the minimum lease length
router.use("/lease-terms", leaseTermsRoutes);
router.use("/pdf", pdfRoutes);
router.use("/waafipay", waafipayRoutes);
// TEMP — remove later (job-demo)
router.use("/job-demo", jobDemoRoutes);

export default router;
