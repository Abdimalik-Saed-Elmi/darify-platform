import { Module, type DynamicModule } from "@nestjs/common";
import { createLeaseForUnit, listLeasesForTenant, listLeasesForUnit } from "@/controller/admin/lease/LeaseController";
import { LEASE_HANDLERS, type LeaseHandlers } from "./application/leases";
import { LeasesController } from "./presentation/leases.controller";

/** The handlers, bound to the port by token. */
export const leaseHandlers: LeaseHandlers = { listLeasesForUnit, createLeaseForUnit, listLeasesForTenant } as unknown as LeaseHandlers;

/**
 * PM'S LEASES MODULE (ADR-060). It registers the routes and nothing in front of them: the guard chains (each mount's, and
 * the admin mount's pm write gates) are the composition root's, exactly as the Express router files owned them.
 */
@Module({})
export class LeasesModule {
  static register(): DynamicModule {
    return {
      module: LeasesModule,
      controllers: [LeasesController],
      providers: [{ provide: LEASE_HANDLERS, useValue: leaseHandlers }],
    };
  }
}
