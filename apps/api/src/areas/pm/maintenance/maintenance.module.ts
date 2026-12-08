import { Module, type DynamicModule } from "@nestjs/common";
import { MAINTENANCE_REQUESTS, MAINTENANCE_STORE, MaintenanceRequests, type MaintenanceStore } from "./application/maintenance";
import { PrismaMaintenanceStore } from "./infrastructure/prisma-maintenance";
import { MaintenanceController } from "./presentation/maintenance.controller";

/**
 * PROPERTY MANAGEMENT'S MAINTENANCE REQUESTS MODULE (pm, issue #163): every route of /maintenance-requests on both
 * mounts and of a Building's maintenance requests on /admin/buildings, /admin/branches and /manager/buildings. The
 * shape of the pm building-door module (#110): the controller gets the application service by token, never an
 * infrastructure class; the service gets its port bound here to the infrastructure that implements it.
 *
 * The module registers the routes and nothing in front of them: the guard chains (each mount's, and the pm write gate
 * on the admin mounts) are the composition root's, exactly as the Express router files - not the controllers - owned them.
 */
@Module({})
export class MaintenanceModule {
  static register(): DynamicModule {
    return {
      module: MaintenanceModule,
      controllers: [MaintenanceController],
      providers: [
        PrismaMaintenanceStore,
        { provide: MAINTENANCE_STORE, useExisting: PrismaMaintenanceStore },
        { provide: MAINTENANCE_REQUESTS, useFactory: (s: MaintenanceStore) => new MaintenanceRequests(s), inject: [MAINTENANCE_STORE] },
      ],
    };
  }
}
