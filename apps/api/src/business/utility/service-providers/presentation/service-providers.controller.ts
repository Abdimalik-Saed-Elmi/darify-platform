import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import {
  utilityCompanyCreateSchema,
  utilityCompanyListQuerySchema,
  utilityCompanyUpdateSchema,
  utilityUserCreateSchema,
  utilityUserUpdateSchema,
} from "@/validation/admin/utility/UtilityValidation";
import { SERVICE_PROVIDERS_HANDLERS, type ServiceProvidersHandlers } from "../application/service-providers";
import * as R from "./service-providers.routes";

/** THE SERVICE PROVIDERS OF A COMPANY AND THEIR LOGINS (ADR-060): every route src/routes/admin/utility/UtilityCompany.Routes.ts served, in its order. */
@Controller()
export class ServiceProvidersController {
  constructor(@Inject(SERVICE_PROVIDERS_HANDLERS) private readonly handlers: ServiceProvidersHandlers) {}

  /** GET /admin/utility-companies. */
  @Input({ query: utilityCompanyListQuerySchema })
  @Get(R.SERVICE_PROVIDERS_ROUTE)
  listUtilityCompanies(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listUtilityCompanies(req as never, res as never);
  }

  /** GET /admin/utility-companies/assignable-users. */
  @Get(R.ASSIGNABLE_USERS_ROUTE)
  listAssignableUtilityUsers(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listAssignableUtilityUsers(req as never, res as never);
  }

  /** POST /admin/utility-companies. */
  @Input({ body: utilityCompanyCreateSchema })
  @Post(R.SERVICE_PROVIDERS_ROUTE)
  createUtilityCompany(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createUtilityCompany(req as never, res as never);
  }

  /** GET /admin/utility-companies/:utilityCompanyId. */
  @Get(R.SERVICE_PROVIDER_ROUTE)
  getUtilityCompanyById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getUtilityCompanyById(req as never, res as never);
  }

  /** PUT /admin/utility-companies/:utilityCompanyId. */
  @Input({ body: utilityCompanyUpdateSchema })
  @Put(R.SERVICE_PROVIDER_ROUTE)
  updateUtilityCompany(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateUtilityCompany(req as never, res as never);
  }

  /** DELETE /admin/utility-companies/:utilityCompanyId. */
  @Delete(R.SERVICE_PROVIDER_ROUTE)
  deleteUtilityCompany(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteUtilityCompany(req as never, res as never);
  }

  /** GET /admin/utility-companies/:utilityCompanyId/users. */
  @Get(R.SERVICE_PROVIDER_USERS_ROUTE)
  listUtilityCompanyUsers(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listUtilityCompanyUsers(req as never, res as never);
  }

  /** POST /admin/utility-companies/:utilityCompanyId/users. */
  @Input({ body: utilityUserCreateSchema })
  @Post(R.SERVICE_PROVIDER_USERS_ROUTE)
  createUtilityCompanyUser(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createUtilityCompanyUser(req as never, res as never);
  }

  /** PUT /admin/utility-companies/:utilityCompanyId/users/:userId. */
  @Input({ body: utilityUserUpdateSchema })
  @Put(R.SERVICE_PROVIDER_USER_ROUTE)
  updateUtilityCompanyUser(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateUtilityCompanyUser(req as never, res as never);
  }

  /** DELETE /admin/utility-companies/:utilityCompanyId/users/:userId. */
  @Delete(R.SERVICE_PROVIDER_USER_ROUTE)
  deleteUtilityCompanyUser(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteUtilityCompanyUser(req as never, res as never);
  }
}
