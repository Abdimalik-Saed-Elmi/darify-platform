import { Module, type DynamicModule } from "@nestjs/common";
import { COMPANY_WRITABILITY, type CompanyWritability } from "./application/unit-type-access";
import { UNIT_TYPE_AUDIT_TRAIL, UNIT_TYPE_REPOSITORY, type UnitTypeAuditTrail, type UnitTypeRepository } from "./application/unit-type-ports";
import { BULK_CREATE_UNIT_TYPES, BulkCreateUnitTypes, CREATE_UNIT_TYPE, CreateUnitType } from "./application/create-unit-types";
import { DELETE_UNIT_TYPE, DeleteUnitType, UPDATE_UNIT_TYPE, UpdateUnitType } from "./application/edit-unit-types";
import { GET_UNIT_TYPE, GetUnitType, LIST_UNIT_TYPES, ListUnitTypes } from "./application/read-unit-types";
import { AuditLogUnitTypeTrail } from "./infrastructure/audit-log.unit-type-audit-trail";
import { PrismaUnitTypeRepository } from "./infrastructure/prisma-unit-type.repository";
import { UnitTypeController } from "./presentation/unit-type.controller";

/**
 * THE UNIT-TYPE MODULE (core, issue #105): every unit-type route of both mounts. The shape is FacilityModule's
 * (#103/#104): the controller gets the application services by token, never an infrastructure class; the services
 * get their ports bound here to the infrastructure that implements them.
 *
 * Whether a Company may write is platform's answer, and core reads only kernel (src/architecture/areas.ts), so the
 * composition root passes that port in (register's argument). The guard chain in front of the routes is the
 * composition root's too, exactly as the Express router files - not the controller - owned it.
 */
@Module({})
export class UnitTypeModule {
  static register(ports: { companyWritability: CompanyWritability }): DynamicModule {
    const writes = (S: new (r: UnitTypeRepository, a: UnitTypeAuditTrail, w: CompanyWritability) => unknown) => ({
      useFactory: (r: UnitTypeRepository, a: UnitTypeAuditTrail, w: CompanyWritability) => new S(r, a, w),
      inject: [UNIT_TYPE_REPOSITORY, UNIT_TYPE_AUDIT_TRAIL, COMPANY_WRITABILITY],
    });
    return {
      module: UnitTypeModule,
      controllers: [UnitTypeController],
      providers: [
        PrismaUnitTypeRepository,
        AuditLogUnitTypeTrail,
        { provide: UNIT_TYPE_REPOSITORY, useExisting: PrismaUnitTypeRepository },
        { provide: UNIT_TYPE_AUDIT_TRAIL, useExisting: AuditLogUnitTypeTrail },
        { provide: COMPANY_WRITABILITY, useValue: ports.companyWritability },
        { provide: CREATE_UNIT_TYPE, ...writes(CreateUnitType) },
        { provide: BULK_CREATE_UNIT_TYPES, ...writes(BulkCreateUnitTypes) },
        { provide: UPDATE_UNIT_TYPE, ...writes(UpdateUnitType) },
        { provide: DELETE_UNIT_TYPE, ...writes(DeleteUnitType) },
        { provide: LIST_UNIT_TYPES, useFactory: (r: UnitTypeRepository) => new ListUnitTypes(r), inject: [UNIT_TYPE_REPOSITORY] },
        { provide: GET_UNIT_TYPE, useFactory: (r: UnitTypeRepository) => new GetUnitType(r), inject: [UNIT_TYPE_REPOSITORY] },
      ],
    };
  }
}
