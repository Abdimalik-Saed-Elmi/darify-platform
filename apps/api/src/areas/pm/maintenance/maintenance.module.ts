import { Module, type DynamicModule } from "@nestjs/common";
import { MAINTENANCE_REQUESTS, MAINTENANCE_STORE, MaintenanceRequests, type MaintenanceStore } from "./application/maintenance";
import { PrismaMaintenanceStore } from "./infrastructure/prisma-maintenance";
import { MaintenanceController } from "./presentation/maintenance.controller";

/**
 * PROPERTY MANAGEMENT'S MAINTENANCE REQUESTS MODULE (pm, issue #163): every route of /maintenance-requests on both
 * mounts and of a Building's maintenance requests on /admin/buildings, /admin/branches and /manager/buildings. One
 * application facade (MaintenanceRequests), not one use case per operation as the pm building-door module (#110) has:
 * the controller gets the facade by token, never an infrastructure class, and the facade gets its port bound here to
 * the infrastructure that implements it. The check order lives in the controller; #174 moves the company scope into
 * the repository's types.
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
