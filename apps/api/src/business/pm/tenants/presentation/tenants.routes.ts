/**
 * The paths NestJS serves for pm's tenants, written ONCE (issue #203, P2-16). The controller registers them and the
 * composition root (src/routes/nest/binders/tenants.ts) puts each mount's legacy guard chain in front of exactly these
 * paths, so a path cannot be served without its guards by being spelt twice:
 *
 *   /admin/tenants...                      the admin mount's guards, then requirePmForWrites("/tenants")
 *   /admin/tenants/:tenantId/documents     the admin mount's guards, then requirePmForWrites("/tenants/:tenantId/documents");
 *                                          on the POST, the router's companyDocumentsUpload and validateUploadedFileContent
 *   /manager/tenants...                    the manager mount's guards, then the same gates; the documents POST, the same multer and check
 *
 * (src/routes/admin/tenant/Tenant.Routes.ts and TenantDocuments.Routes.ts, src/routes/admin/index.ts:156,165 and
 * src/routes/manager/Manager.Routes.ts:70,77 before #203.) Their neighbour stays on Express: /tenants/:tenantId/leases
 * on both mounts, which is NestJS's too since ADR-060 (src/business/pm/leases).
 */
export const TENANTS_ROUTES = {
  admin: "api/v1/admin/tenants",
  manager: "api/v1/manager/tenants",
} as const;

export const TENANT_IMPORT_ROUTES = {
  admin: "api/v1/admin/tenants/import",
  manager: "api/v1/manager/tenants/import",
} as const;

export const TENANT_CREATE_USER_ROUTES = {
  admin: "api/v1/admin/tenants/:tenantId/create-user",
  manager: "api/v1/manager/tenants/:tenantId/create-user",
} as const;

export const TENANT_BY_ID_ROUTES = {
  admin: "api/v1/admin/tenants/:tenantId",
  manager: "api/v1/manager/tenants/:tenantId",
} as const;

export const TENANT_DOCUMENTS_ROUTES = {
  admin: "api/v1/admin/tenants/:tenantId/documents",
  manager: "api/v1/manager/tenants/:tenantId/documents",
} as const;
