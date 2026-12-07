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
import {
  DELETE_FACILITY,
  DeleteFacility,
  FACILITY_EDIT_AUDIT_TRAIL,
  FACILITY_EDITOR,
  UPDATE_FACILITY,
  UpdateFacility,
  type FacilityEditAuditTrail,
  type FacilityEditor,
} from "./application/edit-facility";
import { FACILITY_READER, GET_FACILITY, GetFacility, LIST_FACILITIES, ListFacilities, type FacilityReader } from "./application/read-facilities";
import { AuditLogFacilityTrail } from "./infrastructure/audit-log.facility-audit-trail";
import { PrismaFacilityRepository } from "./infrastructure/prisma-facility.repository";
import { FacilityController } from "./presentation/facility.controller";

/**
 * THE FACILITY MODULE (core), the first NestJS module (issue #103); since #104 it serves every facility route of both mounts. It wires its own layers: the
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
        PrismaFacilityRepository,
        AuditLogFacilityTrail,
        // One repository and one audit adapter, bound to each port that the services name (#104).
        { provide: FACILITY_REPOSITORY, useExisting: PrismaFacilityRepository },
        { provide: FACILITY_READER, useExisting: PrismaFacilityRepository },
        { provide: FACILITY_EDITOR, useExisting: PrismaFacilityRepository },
        { provide: FACILITY_AUDIT_TRAIL, useExisting: AuditLogFacilityTrail },
        { provide: FACILITY_EDIT_AUDIT_TRAIL, useExisting: AuditLogFacilityTrail },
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
        { provide: LIST_FACILITIES, useFactory: (r: FacilityReader) => new ListFacilities(r), inject: [FACILITY_READER] },
        { provide: GET_FACILITY, useFactory: (r: FacilityReader) => new GetFacility(r), inject: [FACILITY_READER] },
        {
          provide: UPDATE_FACILITY,
          useFactory: (r: FacilityEditor, a: FacilityEditAuditTrail, w: CompanyWritability) => new UpdateFacility(r, a, w),
          inject: [FACILITY_EDITOR, FACILITY_EDIT_AUDIT_TRAIL, COMPANY_WRITABILITY],
        },
        {
          provide: DELETE_FACILITY,
          useFactory: (r: FacilityEditor, a: FacilityEditAuditTrail, w: CompanyWritability) => new DeleteFacility(r, a, w),
          inject: [FACILITY_EDITOR, FACILITY_EDIT_AUDIT_TRAIL, COMPANY_WRITABILITY],
        },
      ],
    };
  }
}
