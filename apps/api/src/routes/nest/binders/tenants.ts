import type express from "express";
import { RequestMethod } from "@nestjs/common";
import { requirePmForWrites } from "@/platform/access/pm-write-gate";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { TenantsModule } from "@/business/pm/tenants/tenants.module";
import {
  TENANT_BY_ID_ROUTES,
  TENANT_CREATE_USER_ROUTES,
  TENANT_DOCUMENTS_ROUTES,
  TENANT_IMPORT_ROUTES,
  TENANTS_ROUTES,
} from "@/business/pm/tenants/presentation/tenants.routes";
import type { AreaBinder } from "./index";
import type { BoundRoute } from "./chain";

type Mount = "admin" | "manager";

/** #203: the routes Tenant.Routes.ts served on a mount, in its order. Each pair bound EXACTLY ONCE, HEAD not of its own. */
export const tenantRoutesOf = (mount: Mount): BoundRoute[] => [
  { path: TENANTS_ROUTES[mount], method: RequestMethod.GET },
  { path: TENANTS_ROUTES[mount], method: RequestMethod.POST },
  { path: TENANT_IMPORT_ROUTES[mount], method: RequestMethod.POST },
  { path: TENANT_CREATE_USER_ROUTES[mount], method: RequestMethod.POST },
  { path: TENANT_BY_ID_ROUTES[mount], method: RequestMethod.GET },
  { path: TENANT_BY_ID_ROUTES[mount], method: RequestMethod.PUT },
  { path: TENANT_BY_ID_ROUTES[mount], method: RequestMethod.DELETE },
];
/** #203: TenantDocuments.Routes.ts's GET (the mount's guards alone) and POST (then its multer and content check). */
export const tenantDocumentsListOf = (mount: Mount): BoundRoute => ({ path: TENANT_DOCUMENTS_ROUTES[mount], method: RequestMethod.GET });
export const tenantDocumentsUploadOf = (mount: Mount): BoundRoute => ({ path: TENANT_DOCUMENTS_ROUTES[mount], method: RequestMethod.POST });

/**
 * #203 (P2-16): PM'S TENANTS. Express mounted the two routers, on each mount, as
 *
 *   admin    adminRoutes.use("/tenants/:tenantId/documents", requirePmForWrites("/tenants/:tenantId/documents"), tenantDocumentsRoutes)
 *            adminRoutes.use("/tenants", requirePmForWrites("/tenants"), tenantRoutes)          (src/routes/admin/index.ts:156,165)
 *   manager  router.use("/tenants/:tenantId/documents", tenantDocumentsRoutes)
 *            router.use("/tenants", tenantRoutes)                                              (Manager.Routes.ts:70,77)
 *
 * and the documents router ran `companyDocumentsUpload, validateUploadedFileContent` before its POST handler. So each
 * route's chain is its mount's guards, then the pm write gate of the mount it came through, then (the documents
 * POST) the multer and the content check. A multer error goes on to LegacyErrorFilter - the legacy global handler - as
 * it went there from the router.
 *
 * WHICH CHAIN AN UNDECODABLE :tenantId MET: on /tenants/:tenantId/documents the MOUNT's own layer decoded it, before
 * the pm gate - the mount's guards alone; on /tenants/:tenantId and /:tenantId/create-user the ROUTER's layer decoded
 * it, after the "/tenants" mount's pm gate.
 */
export const tenantsBinder: AreaBinder = {
  area: "P2-16 pm tenants",
  modules: () => [TenantsModule.register()],
  bind(ctx) {
    const pmTenants = requirePmForWrites("/tenants") as express.RequestHandler;
    const pmDocuments = requirePmForWrites("/tenants/:tenantId/documents") as express.RequestHandler;
    const upload = [companyDocumentsUpload, validateUploadedFileContent] as express.RequestHandler[];
    const adminTenants = ctx.legacyChain([...ctx.adminChain, pmTenants]);
    const adminDocuments = ctx.legacyChain([...ctx.adminChain, pmDocuments]);
    const adminDocumentsUpload = ctx.legacyChain([...ctx.adminChain, pmDocuments, ...upload]);
    const managerTenants = ctx.legacyChain([...ctx.managerChain, pmTenants]);
    const managerDocuments = ctx.legacyChain([...ctx.managerChain, pmDocuments]);
    const managerDocumentsUpload = ctx.legacyChain([...ctx.managerChain, pmDocuments, ...upload]);

    ctx.gateway.use(undecodableParamOf(ctx.chains.admin, [TENANT_DOCUMENTS_ROUTES.admin]));
    ctx.gateway.use(undecodableParamOf(adminTenants, [TENANT_CREATE_USER_ROUTES.admin, TENANT_BY_ID_ROUTES.admin]));
    ctx.gateway.use(undecodableParamOf(ctx.chains.manager, [TENANT_DOCUMENTS_ROUTES.manager]));
    ctx.gateway.use(undecodableParamOf(managerTenants, [TENANT_CREATE_USER_ROUTES.manager, TENANT_BY_ID_ROUTES.manager]));

    ctx.consumer.apply(adminDocuments).forRoutes(tenantDocumentsListOf("admin"));
    ctx.consumer.apply(adminDocumentsUpload).forRoutes(tenantDocumentsUploadOf("admin"));
    ctx.consumer.apply(adminTenants).forRoutes(...tenantRoutesOf("admin"));
    ctx.consumer.apply(managerTenants).forRoutes(...tenantRoutesOf("manager"));
    ctx.consumer.apply(managerDocuments).forRoutes(tenantDocumentsListOf("manager"));
    ctx.consumer.apply(managerDocumentsUpload).forRoutes(tenantDocumentsUploadOf("manager"));
  },
};
