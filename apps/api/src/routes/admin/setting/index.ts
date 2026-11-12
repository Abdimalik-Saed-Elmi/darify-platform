import { Router } from "express";
import notificationRoutes from "./notifications.Routes";
import emailRoutes from "./email.Routes";
import emailTemplatesRoutes from "./email-templates.Routes";
import automationRoutes from "./automation.Routes";
// brief 14 D
import leaseTermsRoutes from "./lease-terms.Routes";
import smsRoutes from "./sms.Routes";
import whatsappRoutes from "./whatsapp.Routes";
import pdfRoutes from "./pdf.Routes";
import waafipayRoutes from "./waafipay.Routes";
import companyProfileRoutes from "./company-profile.Routes";
// TEMP — remove later (job-demo)
import jobDemoRoutes from "./job-demo.Routes";

const router = Router();

router.use("/company-profile", companyProfileRoutes);
router.use("/notifications", notificationRoutes);
router.use("/email", emailRoutes);
router.use("/email-templates", emailTemplatesRoutes);
router.use("/automation", automationRoutes);
// brief 14 D: the minimum lease length
router.use("/lease-terms", leaseTermsRoutes);
router.use("/sms", smsRoutes);
router.use("/whatsapp", whatsappRoutes);
router.use("/pdf", pdfRoutes);
router.use("/waafipay", waafipayRoutes);
// TEMP — remove later (job-demo)
router.use("/job-demo", jobDemoRoutes);

export default router;
