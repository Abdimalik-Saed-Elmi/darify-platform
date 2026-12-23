/**
 * PM'S TENANTS ON NESTJS (issue #203, P2-16): the port the controller is given.
 *
 * Phase 2 preserves Express behaviour byte for byte. The nine handlers below are TenantController.ts's seven and
 * TenantDocumentController.ts's two, MOVED UNCHANGED to ../infrastructure (tenant-handlers.ts,
 * tenant-document-handlers.ts): each reads the request and writes the response itself, exactly as it did behind the
 * Express routers, so every check runs in the same order, with the same bodies, the same log lines and the same 500.
 * The controller is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chains in
 * front of each route are the composition root's (src/routes/nest/binders/tenants.ts), as the router files owned them.
 *
 * The request and response are the Express objects Nest hands the controller (`@Req()`, `@Res()`); this layer names
 * no package, so their types are opaque here.
 */
export const TENANT_HANDLERS = Symbol("TENANT_HANDLERS");

export type TenantHandler = (req: never, res: never) => Promise<unknown>;

export interface TenantHandlers {
  listTenants: TenantHandler;
  getTenant: TenantHandler;
  createTenant: TenantHandler;
  importTenantsBulk: TenantHandler;
  createTenantUser: TenantHandler;
  updateTenant: TenantHandler;
  deleteTenant: TenantHandler;
  listTenantDocuments: TenantHandler;
  uploadTenantDocument: TenantHandler;
}
