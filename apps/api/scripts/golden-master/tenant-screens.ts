import type { Request, Response } from "express";
import { createTenant as createTenantHandler } from "../../src/business/pm/tenants/infrastructure/tenant-handlers";
import type { TenantHandlers } from "../../src/business/pm/tenants/application/tenants";
import { TenantsController } from "../../src/business/pm/tenants/presentation/tenants.controller";

/**
 * #203: THE GOLDEN MASTER'S TENANT CREATE, ON THE NESTJS ROUTE. POST /admin/tenants is answered by the NestJS
 * TenantsController (src/business/pm/tenants); TenantController.ts is deleted and its handlers moved, unchanged, to the
 * area's infrastructure. Here the controller is built with the handler the module binds for that route
 * (src/business/pm/tenants/tenants.module.ts) and called as the golden master calls every handler - as
 * ./unit-screens.ts does for #108. It runs on whichever Prisma client is active - MongoDB for the golden master.
 */
const unused = undefined as never; // the other routes: the scenario never reaches them
const controller = new TenantsController({
  listTenants: unused,
  getTenant: unused,
  createTenant: createTenantHandler,
  importTenantsBulk: unused,
  createTenantUser: unused,
  updateTenant: unused,
  deleteTenant: unused,
  listTenantDocuments: unused,
  uploadTenantDocument: unused,
} as unknown as TenantHandlers);

export const createTenant = (req: Request, res: Response) => controller.create(req, res);
