import { Controller, Delete, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { AUDIT_LOG_HANDLERS, type AuditLogHandlers } from "../application/audit-log";
import { AUDIT_LOGS_BY_ENTITY_ROUTE, AUDIT_LOGS_BY_USER_ROUTE, AUDIT_LOGS_ROUTE, AUDIT_LOG_BY_ID_ROUTE, AUDIT_STATS_ROUTE, COMPANY_AUDIT_LOGS_ROUTE, COMPANY_AUDIT_STATS_ROUTE } from "./audit-log.routes";

/** THE AUDIT LOG ON NESTJS (ADR-060): every route of Audit.Routes.ts (admin) and auditRoutes.ts (global), which are deleted. /stats is registered before /:id, as it was. */
@Controller()
export class AuditLogController {
  constructor(@Inject(AUDIT_LOG_HANDLERS) private readonly handlers: AuditLogHandlers) {}

  /** GET /admin/audit-logs (getCompanyAuditLogs). */
  @Get(COMPANY_AUDIT_LOGS_ROUTE)
  companyList(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyAuditLogs(req as never, res as never);
  }

  /** GET /admin/audit-logs/stats (getCompanyAuditStats). */
  @Get(COMPANY_AUDIT_STATS_ROUTE)
  companyStats(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyAuditStats(req as never, res as never);
  }

  /** GET /global/audit-logs (getAllAuditLogs). */
  @Get(AUDIT_LOGS_ROUTE)
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAllAuditLogs(req as never, res as never);
  }

  /** GET /global/audit-logs/stats (getAuditLogStats). */
  @Get(AUDIT_STATS_ROUTE)
  stats(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAuditLogStats(req as never, res as never);
  }

  /** GET /global/audit-logs/entity/:entityType/:entityId (getAuditLogsByEntity). */
  @Get(AUDIT_LOGS_BY_ENTITY_ROUTE)
  byEntity(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAuditLogsByEntity(req as never, res as never);
  }

  /** GET /global/audit-logs/user/:userId (getAuditLogsByUser). */
  @Get(AUDIT_LOGS_BY_USER_ROUTE)
  byUser(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAuditLogsByUser(req as never, res as never);
  }

  /** GET /global/audit-logs/:id (getAuditLogById). */
  @Get(AUDIT_LOG_BY_ID_ROUTE)
  byId(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAuditLogById(req as never, res as never);
  }

  /** DELETE /global/audit-logs/:id (deleteAuditLog). */
  @Delete(AUDIT_LOG_BY_ID_ROUTE)
  hide(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteAuditLog(req as never, res as never);
  }
}
