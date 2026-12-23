import { Router } from "express";
import {
  addLeaseTenant,
  listLeaseTenantsForLease,
} from "@/controller/admin/lease/LeaseTenantController";

/** Mounted at /leases/:leaseId/lease-tenants */
export const leaseTenantsUnderLeaseRouter = Router({ mergeParams: true });
leaseTenantsUnderLeaseRouter.get("/", listLeaseTenantsForLease);
leaseTenantsUnderLeaseRouter.post("/", addLeaseTenant);

// ADR-060: /lease-tenants/:leaseTenantId is served by NestJS (src/business/pm/leases).
