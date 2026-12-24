/**
 * PM'S LEASES ON NESTJS (ADR-060): the port the controller is given.
 *
 * The handlers are the functions the Express routers called, UNCHANGED and where they were
 * (src/controller/admin/lease/LeaseController.ts, LeaseTenantController.ts and LeaseDocumentController.ts, and
 * src/controller/admin/rent/RentScheduleController.ts). Each reads the request and writes
 * the response itself, so every check runs in the same order, with the same transactions, audit rows and answers. The
 * controller is given them by token and never imports infrastructure (ADR-057's layer rule); the guard chains are the
 * composition root's (src/routes/nest/binders/property.ts, reservations.ts and leases.ts), as the router files owned them.
 */
export const LEASE_HANDLERS = Symbol("LEASE_HANDLERS");

export type LeaseHandler = (req: never, res: never) => Promise<unknown>;

export interface LeaseHandlers {
  listLeasesForUnit: LeaseHandler;
  createLeaseForUnit: LeaseHandler;
  listLeasesForTenant: LeaseHandler;
  updateLeaseTenant: LeaseHandler;
  deleteLeaseTenant: LeaseHandler;
  listLeases: LeaseHandler;
  getLease: LeaseHandler;
  listLeaseTenantsForLease: LeaseHandler;
  listSchedulesForLease: LeaseHandler;
  listLeaseDocuments: LeaseHandler;
  updateRentSchedule: LeaseHandler;
  deleteRentSchedule: LeaseHandler;
  swapLeaseUnitsHandler: LeaseHandler;
  changeLeaseUnitHandler: LeaseHandler;
  processLeaseTermination: LeaseHandler;
  archiveLease: LeaseHandler;
  unarchiveLease: LeaseHandler;
  updateLease: LeaseHandler;
  deleteLease: LeaseHandler;
  addLeaseTenant: LeaseHandler;
  createScheduleForLease: LeaseHandler;
  regenerateSchedules: LeaseHandler;
  uploadLeaseDocument: LeaseHandler;
}
