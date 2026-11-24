import { Router } from "express";
import {
  getCompanyAuditLogs,
  getCompanyAuditStats,
} from "@/controller/admin/audit/AdminAuditController";

const auditRoutes = Router();

auditRoutes.get("/", getCompanyAuditLogs);
auditRoutes.get("/stats", getCompanyAuditStats);

export default auditRoutes;
