import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { tenantBulkImportSchema, tenantCreateSchema, tenantCreateUserSchema, tenantListQuerySchema, tenantUpdateSchema } from "@/validation/admin/tenant/TenantValidation";
import { TENANT_HANDLERS, type TenantHandlers } from "../application/tenants";
import { TENANT_BY_ID_ROUTES, TENANT_CREATE_USER_ROUTES, TENANT_DOCUMENTS_ROUTES, TENANT_IMPORT_ROUTES, TENANTS_ROUTES } from "./tenants.routes";

/**
 * PM'S TENANTS ON NESTJS (issue #203, P2-16): every route of Tenant.Routes.ts and TenantDocuments.Routes.ts on both
 * mounts - both files deleted. Each route answers through the handler its Express router called (../application/tenants.ts
 * says why they are the same functions); the order of the routes below is the routers' own.
 */
@Controller()
export class TenantsController {
  constructor(@Inject(TENANT_HANDLERS) private readonly handlers: TenantHandlers) {}

  /** GET /tenants (listTenants). */
  @Input({ query: tenantListQuerySchema })
  @Get([TENANTS_ROUTES.admin, TENANTS_ROUTES.manager])
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listTenants(req as never, res as never);
  }

  /** POST /tenants (createTenant). */
  @Input({ body: tenantCreateSchema })
  @Post([TENANTS_ROUTES.admin, TENANTS_ROUTES.manager])
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createTenant(req as never, res as never);
  }

  /** POST /tenants/import (importTenantsBulk). */
  @Input({ body: tenantBulkImportSchema })
  @Post([TENANT_IMPORT_ROUTES.admin, TENANT_IMPORT_ROUTES.manager])
  importBulk(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.importTenantsBulk(req as never, res as never);
  }

  /** POST /tenants/:tenantId/create-user (createTenantUser). */
  @Input({ body: tenantCreateUserSchema })
  @Post([TENANT_CREATE_USER_ROUTES.admin, TENANT_CREATE_USER_ROUTES.manager])
  createUser(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createTenantUser(req as never, res as never);
  }

  /** GET /tenants/:tenantId (getTenant). */
  @Get([TENANT_BY_ID_ROUTES.admin, TENANT_BY_ID_ROUTES.manager])
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTenant(req as never, res as never);
  }

  /** PUT /tenants/:tenantId (updateTenant). */
  @Input({ body: tenantUpdateSchema })
  @Put([TENANT_BY_ID_ROUTES.admin, TENANT_BY_ID_ROUTES.manager])
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateTenant(req as never, res as never);
  }

  /** DELETE /tenants/:tenantId (deleteTenant). */
  @Delete([TENANT_BY_ID_ROUTES.admin, TENANT_BY_ID_ROUTES.manager])
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.deleteTenant(req as never, res as never);
  }

  /** GET /tenants/:tenantId/documents (listTenantDocuments). */
  @Get([TENANT_DOCUMENTS_ROUTES.admin, TENANT_DOCUMENTS_ROUTES.manager])
  listDocuments(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listTenantDocuments(req as never, res as never);
  }

  /** POST /tenants/:tenantId/documents (uploadTenantDocument), after the chain's multer and content check. */
  @Post([TENANT_DOCUMENTS_ROUTES.admin, TENANT_DOCUMENTS_ROUTES.manager])
  uploadDocument(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.uploadTenantDocument(req as never, res as never);
  }
}
