import { Router } from "express";
import { bootstrapOwnerForUnit } from "@/controller/admin/owner/OwnerController";

const router = Router({ mergeParams: true });

router.post("/", bootstrapOwnerForUnit);

export default router;
