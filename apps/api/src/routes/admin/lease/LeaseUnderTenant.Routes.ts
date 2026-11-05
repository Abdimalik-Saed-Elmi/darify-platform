import { Router } from "express";
import { listLeasesForTenant } from "@/controller/admin/lease/LeaseController";

const router = Router({ mergeParams: true });

router.get("/", listLeasesForTenant);

export default router;
