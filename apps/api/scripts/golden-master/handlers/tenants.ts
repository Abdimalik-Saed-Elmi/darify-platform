import type { Handler } from "./handler";

/** Plan 02 (Phase 2) slice 5: the tenants the set-up lets Units to (S07, S09). */
export async function tenantHandlers() {
  const ctl = await import("../../../src/controller/admin/tenant/TenantController");
  return {
    createTenant: ctl.createTenant as Handler,
  };
}
