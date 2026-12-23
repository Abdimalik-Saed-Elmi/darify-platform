import type { Handler } from "./handler";

/**
 * Plan 02 (Phase 2) slice 5: the tenants the set-up lets Units to (S07, S09). #203: the create is NestJS's
 * (src/business/pm/tenants); TenantController.ts is deleted. It is answered by the NestJS TenantsController - see
 * ../tenant-screens.ts.
 */
export async function tenantHandlers() {
  const m = await import("../tenant-screens");
  return {
    createTenant: m.createTenant as Handler,
  };
}
