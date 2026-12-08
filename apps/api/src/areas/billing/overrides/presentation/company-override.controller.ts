import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { grantOverrideSchema, revokeOverrideSchema } from "@/validation/global/subscription/OverrideValidation";
import { CompanyOverrideRuleError, type CompanyOverrideAuditContext, type CompanyOverrideGrant } from "../domain/company-override";
import {
  GRANT_COMPANY_OVERRIDE,
  READ_COMPANY_OVERRIDES,
  REVOKE_COMPANY_OVERRIDE,
  type GrantCompanyOverride,
  type ReadCompanyOverrides,
  type RevokeCompanyOverride,
} from "../application/company-overrides";
import { COMPANY_BILLING_ROUTE, COMPANY_OVERRIDE_REVOKE_ROUTE, COMPANY_OVERRIDES_ROUTE } from "./company-override.routes";

type GuardedRequest = Request & { user?: { id?: string } };

/**
 * THE COMPANY OVERRIDES ON NESTJS (issue #153, P3-1 - the first money write on PostgreSQL), on the global mount:
 * platform staff only. In front of each route the composition root (src/routes/nest/ported-routes.ts) runs the
 * legacy chain exactly as Express ran it - helmet, CORS, morgan, the SAME rate limiter instance, the body parsers,
 * cookie-parser, sanitizeAll, apiLogger, the upload error middleware, then the global mount's guards
 * (authenticate, authorize(GLOBAL_ADMIN)) - so each handler starts where its Express handler started
 * (OverridesController.ts at the pinned ref) and answers what it answered:
 *
 *   the request schema refuses   -> 400 { success:false, error: <zod fieldErrors> }
 *   the service refuses          -> its status { success:false, error: <its message>, code }
 *   granted                      -> 201 { success:true, data: <row> }
 *   revoked                      -> 200 { success:true, data: <row> }
 *   read                         -> 200 { success:true, data: { overrides, billing } } | { success:true, data: <bill> }
 *   anything else - a failing audit write after the row included -> 500 { success:false, error: <the handler's words> }, logged as before.
 *
 * The audit row's ip is the socket's (req.socket.remoteAddress), not req.ip: X-Forwarded-For is not read, as it was not.
 */
@Controller()
export class CompanyOverrideController {
  constructor(
    @Inject(GRANT_COMPANY_OVERRIDE) private readonly grantOverride: GrantCompanyOverride,
    @Inject(REVOKE_COMPANY_OVERRIDE) private readonly revokeOverride: RevokeCompanyOverride,
    @Inject(READ_COMPANY_OVERRIDES) private readonly readOverrides: ReadCompanyOverrides,
  ) {}

  /** GET /:companyId/overrides - the live ones (?includeRevoked=true: every one) and the bill, read together. */
  @Get(COMPANY_OVERRIDES_ROUTE)
  async list(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const includeRevoked = req.query.includeRevoked === "true";
      const data = await this.readOverrides.overridesAndBill(req.params.companyId, includeRevoked);
      res.status(200).json({ success: true, data });
    } catch (error) {
      fail(res, error, "Failed to read the company's overrides");
    }
  }

  /** GET /:companyId/billing - what this Company pays and what it is entitled to, from the one calculation. */
  @Get(COMPANY_BILLING_ROUTE)
  async billing(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await this.readOverrides.bill(req.params.companyId) });
    } catch (error) {
      fail(res, error, "Failed to work out what the company pays");
    }
  }

  /** POST /:companyId/overrides - one override granted, then its audit row. */
  @Post(COMPANY_OVERRIDES_ROUTE)
  async grant(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const parsed = grantOverrideSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const grant: CompanyOverrideGrant = {
        ...parsed.data,
        startsOn: parsed.data.startsOn ? new Date(parsed.data.startsOn) : null,
        endsOn: parsed.data.endsOn ? new Date(parsed.data.endsOn) : null,
      };
      const row = await this.grantOverride.execute(req.params.companyId, grant, auditContextOf(req));
      res.status(201).json({ success: true, data: row });
    } catch (error) {
      fail(res, error, "Failed to grant the override");
    }
  }

  /** POST /overrides/:overrideId/revoke - revoked with a reason, then its audit row. */
  @Post(COMPANY_OVERRIDE_REVOKE_ROUTE)
  async revoke(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const parsed = revokeOverrideSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const row = await this.revokeOverride.execute(req.params.overrideId, parsed.data.reason, auditContextOf(req));
      res.status(200).json({ success: true, data: row });
    } catch (error) {
      fail(res, error, "Failed to revoke the override");
    }
  }
}

function auditContextOf(req: GuardedRequest): CompanyOverrideAuditContext {
  return { actorUserId: req.user?.id ?? null, ipAddress: req.socket?.remoteAddress, userAgent: req.get?.("user-agent") };
}

function fail(res: Response, error: unknown, fallback: string): void {
  if (error instanceof CompanyOverrideRuleError) {
    res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ success: false, error: fallback });
}
