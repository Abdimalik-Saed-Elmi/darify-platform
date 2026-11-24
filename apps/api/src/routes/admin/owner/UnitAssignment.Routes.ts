import { Router } from "express";
import { listUnitAssignments } from "@/controller/admin/owner/UnitAssignmentController";
import { listOwnerPayments } from "@/controller/admin/owner/OwnerFinanceController";

const router = Router();

router.get("/", listUnitAssignments);

export default router;

export const ownerPaymentsRouter = Router();
ownerPaymentsRouter.get("/", listOwnerPayments);
