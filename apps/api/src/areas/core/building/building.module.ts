import { Module, type DynamicModule } from "@nestjs/common";
import { BUILDING_AUDIT_TRAIL, BUILDING_COMPANY_WRITABILITY, BUILDING_REPOSITORY, type BuildingCompanyWritability } from "./application/building-access";
import {
  TOGGLE_BUILDING_STATUS,
  ToggleBuildingStatus,
  type BuildingStatusAuditTrail,
  type BuildingStatusRepository,
} from "./application/toggle-building-status";
import { AuditLogBuildingTrail } from "./infrastructure/audit-log.building-audit-trail";
import { PrismaBuildingRepository } from "./infrastructure/prisma-building.repository";
import { BuildingController } from "./presentation/building.controller";

/**
 * THE BUILDING MODULE (core), issue #107 - the shape of the Facility module (src/areas/core/facility). It
 * wires its own layers: the controller (presentation) gets the application services by token, never an
 * infrastructure class; each service gets its ports bound here to the infrastructure that implements them.
 *
 * One port is NOT core's to implement: whether a Company may write is platform's answer, and core reads
 * only kernel (src/architecture/areas.ts). The composition root passes it in (register's argument).
 *
 * The module registers the routes and nothing in front of them: the guard chain is the composition root's,
 * exactly as the Express router files (src/routes/admin/index.ts, Manager.Routes.ts) - not the controller -
 * owned it.
 */
@Module({})
export class BuildingModule {
  static register(ports: { companyWritability: BuildingCompanyWritability }): DynamicModule {
    return {
      module: BuildingModule,
      controllers: [BuildingController],
      providers: [
        { provide: BUILDING_REPOSITORY, useClass: PrismaBuildingRepository },
        { provide: BUILDING_AUDIT_TRAIL, useClass: AuditLogBuildingTrail },
        { provide: BUILDING_COMPANY_WRITABILITY, useValue: ports.companyWritability },
        {
          provide: TOGGLE_BUILDING_STATUS,
          useFactory: (r: BuildingStatusRepository, a: BuildingStatusAuditTrail, w: BuildingCompanyWritability) => new ToggleBuildingStatus(r, a, w),
          inject: [BUILDING_REPOSITORY, BUILDING_AUDIT_TRAIL, BUILDING_COMPANY_WRITABILITY],
        },
      ],
    };
  }
}
