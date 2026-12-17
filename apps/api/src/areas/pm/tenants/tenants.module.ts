import { Module, type DynamicModule } from "@nestjs/common";
import { TENANT_HANDLERS, type TenantHandlers } from "./application/tenants";
import { createTenant, createTenantUser, deleteTenant, getTenant, importTenantsBulk, listTenants, updateTenant } from "./infrastructure/tenant-handlers";
import { listTenantDocuments, uploadTenantDocument } from "./infrastructure/tenant-document-handlers";
import { TenantsController } from "./presentation/tenants.controller";

/** The handlers, bound to the port by token. (The golden master builds its own controller: scripts/golden-master/tenant-screens.ts.) */
export const tenantHandlers: TenantHandlers = {
  listTenants,
  getTenant,
  createTenant,
  importTenantsBulk,
  createTenantUser,
  updateTenant,
  deleteTenant,
  listTenantDocuments,
  uploadTenantDocument,
} as unknown as TenantHandlers;

/**
 * PM'S TENANTS MODULE (issue #203): every route of /tenants and /tenants/:tenantId/documents on both mounts. The module
 * registers the routes and nothing in front of them: the guard chains (each mount's, the admin mount's two pm write
 * gates, and the documents POST's multer and content check) are the composition root's, exactly as the Express router
 * files - not the controllers - owned them.
 */
@Module({})
export class TenantsModule {
  static register(): DynamicModule {
    return {
      module: TenantsModule,
      controllers: [TenantsController],
      providers: [{ provide: TENANT_HANDLERS, useValue: tenantHandlers }],
    };
  }
}
