import { Router } from "express";
import { getLeaseTermsSettings, updateLeaseTermsSettings } from "@/controller/admin/lease/LeaseTermsSettingsController";

/** /admin/settings/lease-terms (brief 14 D): the minimum lease length. */
const router = Router();

router.get("/", getLeaseTermsSettings);
router.put("/", updateLeaseTermsSettings);

export default router;
