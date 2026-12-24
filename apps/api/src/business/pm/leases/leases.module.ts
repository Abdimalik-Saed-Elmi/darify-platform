import { Module, type DynamicModule } from "@nestjs/common";
import {
  archiveLease,
  changeLeaseUnitHandler,
  createLeaseForUnit,
  deleteLease,
  getLease,
  listLeases,
  listLeasesForTenant,
  listLeasesForUnit,
  processLeaseTermination,
  swapLeaseUnitsHandler,
  unarchiveLease,
  updateLease,
} from "@/controller/admin/lease/LeaseController";
import { listLeaseDocuments, uploadLeaseDocument } from "@/controller/admin/lease/LeaseDocumentController";
import { addLeaseTenant, deleteLeaseTenant, listLeaseTenantsForLease, updateLeaseTenant } from "@/controller/admin/lease/LeaseTenantController";
import { createScheduleForLease, deleteRentSchedule, listSchedulesForLease, regenerateSchedules, updateRentSchedule } from "@/controller/admin/rent/RentScheduleController";
import { LEASE_HANDLERS, type LeaseHandlers } from "./application/leases";
import { LeaseTenantsController } from "./presentation/lease-tenants.controller";
import { LeasesController } from "./presentation/leases.controller";
import { RentSchedulesController } from "./presentation/rent-schedules.controller";

/** The handlers, bound to the port by token. */
export const leaseHandlers: LeaseHandlers = {
  listLeasesForUnit,
  createLeaseForUnit,
  listLeasesForTenant,
  updateLeaseTenant,
  deleteLeaseTenant,
  listLeases,
  getLease,
  listLeaseTenantsForLease,
  listSchedulesForLease,
  listLeaseDocuments,
  updateRentSchedule,
  deleteRentSchedule,
  swapLeaseUnitsHandler,
  changeLeaseUnitHandler,
  processLeaseTermination,
  archiveLease,
  unarchiveLease,
  updateLease,
  deleteLease,
  addLeaseTenant,
  createScheduleForLease,
  regenerateSchedules,
  uploadLeaseDocument,
} as unknown as LeaseHandlers;

/**
 * PM'S LEASES MODULE (ADR-060). It registers the routes and nothing in front of them: the guard chains (each mount's, and
 * the admin mount's pm write gates) are the composition root's, exactly as the Express router files owned them.
 */
@Module({})
export class LeasesModule {
  static register(): DynamicModule {
    return {
      module: LeasesModule,
      controllers: [LeasesController, LeaseTenantsController, RentSchedulesController],
      providers: [{ provide: LEASE_HANDLERS, useValue: leaseHandlers }],
    };
  }
}
