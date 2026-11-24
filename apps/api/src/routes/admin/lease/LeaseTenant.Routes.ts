import { Router } from "express";
import {
  addLeaseTenant,
  deleteLeaseTenant,
  listLeaseTenantsForLease,
  updateLeaseTenant,
} from "@/controller/admin/lease/LeaseTenantController";

/** Mounted at /leases/:leaseId/lease-tenants */
export const leaseTenantsUnderLeaseRouter = Router({ mergeParams: true });
leaseTenantsUnderLeaseRouter.get("/", listLeaseTenantsForLease);
leaseTenantsUnderLeaseRouter.post("/", addLeaseTenant);

/** Mounted at /lease-tenants */
export const leaseTenantsByIdRouter = Router();
leaseTenantsByIdRouter.put("/:leaseTenantId", updateLeaseTenant);
leaseTenantsByIdRouter.delete("/:leaseTenantId", deleteLeaseTenant);
