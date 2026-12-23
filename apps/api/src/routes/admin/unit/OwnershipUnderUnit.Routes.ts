import { Router } from "express";
import { listOwnershipsForUnit } from "@/controller/admin/unit/OwnershipController";

const router = Router({ mergeParams: true });

router.get("/", listOwnershipsForUnit);
// #207 (P3 M05): POST / (open an Ownership) is served by NestJS (src/business/core/ownership-writes, through
// src/routes/nest/binders/ownership.ts).

export default router;
