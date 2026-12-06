import { Module, type DynamicModule } from "@nestjs/common";
import {
  COMPANY_WRITABILITY,
  CREATE_FACILITY,
  CreateFacility,
  FACILITY_AUDIT_TRAIL,
  FACILITY_REPOSITORY,
  type CompanyWritability,
  type FacilityAuditTrail,
  type FacilityRepository,
} from "./application/create-facility";
import { BULK_CREATE_FACILITIES, BulkCreateFacilities } from "./application/bulk-create-facilities";
import { AuditLogFacilityTrail } from "./infrastructure/audit-log.facility-audit-trail";
import { PrismaFacilityRepository } from "./infrastructure/prisma-facility.repository";
import { FacilityController } from "./presentation/facility.controller";

/**
 * THE FACILITY MODULE (core), the first NestJS module (issue #103). It wires its own layers: the
 * controller (presentation) gets the application service by token, never an infrastructure class; the
 * service gets its ports bound here to the infrastructure that implements them.
 *
 * One port is NOT core's to implement: whether a Company may write is platform's answer, and core reads
 * only kernel (src/architecture/areas.ts). The composition root passes it in (register's argument).
 *
 * The module registers the route and nothing in front of it: the guard chain is the composition root's,
 * exactly as the Express router file (src/routes/admin/index.ts) - not the controller - owned it.
 */
@Module({})
export class FacilityModule {
  static register(ports: { companyWritability: CompanyWritability }): DynamicModule {
    return {
      module: FacilityModule,
      controllers: [FacilityController],
      providers: [
        { provide: FACILITY_REPOSITORY, useClass: PrismaFacilityRepository },
        { provide: FACILITY_AUDIT_TRAIL, useClass: AuditLogFacilityTrail },
        { provide: COMPANY_WRITABILITY, useValue: ports.companyWritability },
        {
          provide: CREATE_FACILITY,
          useFactory: (r: FacilityRepository, a: FacilityAuditTrail, w: CompanyWritability) => new CreateFacility(r, a, w),
          inject: [FACILITY_REPOSITORY, FACILITY_AUDIT_TRAIL, COMPANY_WRITABILITY],
        },
        {
          provide: BULK_CREATE_FACILITIES,
          useFactory: (r: FacilityRepository, a: FacilityAuditTrail, w: CompanyWritability) => new BulkCreateFacilities(r, a, w),
          inject: [FACILITY_REPOSITORY, FACILITY_AUDIT_TRAIL, COMPANY_WRITABILITY],
        },
      ],
    };
  }
}
