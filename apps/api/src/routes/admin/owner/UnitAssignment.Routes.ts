import { Router } from "express";
import { listOwnerPayments } from "@/controller/admin/owner/OwnerFinanceController";

// ADR-060: GET /unit-assignments is served by NestJS (src/business/pm/unit-owner-writes).
export const ownerPaymentsRouter = Router();
ownerPaymentsRouter.get("/", listOwnerPayments);
