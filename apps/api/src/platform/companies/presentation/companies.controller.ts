import { Controller, Delete, Get, Inject, Patch, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { COMPANIES_HANDLERS, type CompaniesHandlers } from "../application/companies";
import {
  COMPANIES_ANALYTICS_ROUTE,
  COMPANIES_ROUTE,
  COMPANY_ANALYTICS_ROUTE,
  COMPANY_BRANCHES_ROUTE,
  COMPANY_DELETE_ROUTE,
  COMPANY_DOCUMENT_ROUTE,
  COMPANY_LOGO_ROUTE,
  COMPANY_REPORT_ROUTE,
  COMPANY_ROUTE,
  COMPANY_SETUP_ROUTE,
  COMPANY_STATUS_ROUTE,
  COMPANY_TIME_ZONES_ROUTE,
  COMPANY_UPDATE_ROUTE,
} from "./companies.routes";

/** PLATFORM STAFF'S COMPANIES ON NESTJS (ADR-060): the /company routes of src/routes/global/index.ts, every one of them. */
@Controller()
export class CompaniesController {
  constructor(@Inject(COMPANIES_HANDLERS) private readonly handlers: CompaniesHandlers) {}

  /** POST /global/company/setup (createCompany). */
  @Post(COMPANY_SETUP_ROUTE)
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createCompany(req as never, res as never);
  }

  /** GET /global/company/timezones (getCompanyTimeZoneOptions). */
  @Get(COMPANY_TIME_ZONES_ROUTE)
  timeZones(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyTimeZoneOptions(req as never, res as never);
  }

  /** GET /global/company/get (getAllCompanies). */
  @Get(COMPANIES_ROUTE)
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAllCompanies(req as never, res as never);
  }

  /** GET /global/company/get-by-id/:id (getCompanyById). */
  @Get(COMPANY_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyById(req as never, res as never);
  }

  /** PUT /global/company/update/:id (updateCompany). */
  @Put(COMPANY_UPDATE_ROUTE)
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateCompany(req as never, res as never);
  }

  /** POST /global/company/upload/:id/logo (uploadCompanyLogo). */
  @Post(COMPANY_LOGO_ROUTE)
  uploadLogo(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.uploadCompanyLogo(req as never, res as never);
  }

  /** POST /global/company/upload/:id/document (uploadCompanyDocument). */
  @Post(COMPANY_DOCUMENT_ROUTE)
  uploadDocument(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.uploadCompanyDocument(req as never, res as never);
  }

  /** DELETE /global/company/delete/:id (deleteCompany). */
  @Delete(COMPANY_DELETE_ROUTE)
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteCompany(req as never, res as never);
  }

  /** PATCH /global/company/toggle-status/:id (toggleCompanyActiveStatus). */
  @Patch(COMPANY_STATUS_ROUTE)
  toggleStatus(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.toggleCompanyActiveStatus(req as never, res as never);
  }

  /** GET /global/company/report/:id (getCompanyReport). */
  @Get(COMPANY_REPORT_ROUTE)
  report(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyReport(req as never, res as never);
  }

  /** GET /global/company/analytics/:id (getCompanyAnalytics). */
  @Get(COMPANY_ANALYTICS_ROUTE)
  analytics(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyAnalytics(req as never, res as never);
  }

  /** GET /global/company/analytics (getAllCompaniesAnalytics). */
  @Get(COMPANIES_ANALYTICS_ROUTE)
  allAnalytics(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getAllCompaniesAnalytics(req as never, res as never);
  }

  /** GET /global/company/branches/:id (getCompanyBranches). */
  @Get(COMPANY_BRANCHES_ROUTE)
  branches(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getCompanyBranches(req as never, res as never);
  }

  /** PUT /global/company/branches/:id (updateCompanyBranches). */
  @Put(COMPANY_BRANCHES_ROUTE)
  updateBranches(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateCompanyBranches(req as never, res as never);
  }
}
