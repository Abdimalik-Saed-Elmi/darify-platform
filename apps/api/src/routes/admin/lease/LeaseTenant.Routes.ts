import { Router } from "express";
import { addLeaseTenant } from "@/controller/admin/lease/LeaseTenantController";

/** Mounted at /leases/:leaseId/lease-tenants */
export const leaseTenantsUnderLeaseRouter = Router({ mergeParams: true });
leaseTenantsUnderLeaseRouter.post("/", addLeaseTenant);

// ADR-060: GET / of the above and /lease-tenants/:leaseTenantId are served by NestJS (src/business/pm/leases).
