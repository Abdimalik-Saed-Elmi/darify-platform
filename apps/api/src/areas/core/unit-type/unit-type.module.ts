import { Module, type DynamicModule } from "@nestjs/common";
import { COMPANY_WRITABILITY, type CompanyWritability } from "./application/unit-type-access";
import {
  UNIT_TYPE_AUDIT_TRAIL,
  UNIT_TYPE_REPOSITORY,
  UNIT_TYPE_TRANSACTIONS,
  type UnitTypeRepository,
  type UnitTypeTransactions,
} from "./application/unit-type-ports";
import { BULK_CREATE_UNIT_TYPES, BulkCreateUnitTypes, CREATE_UNIT_TYPE, CreateUnitType } from "./application/create-unit-types";
import { DELETE_UNIT_TYPE, DeleteUnitType, UPDATE_UNIT_TYPE, UpdateUnitType } from "./application/edit-unit-types";
import { GET_UNIT_TYPE, GetUnitType, LIST_UNIT_TYPES, ListUnitTypes } from "./application/read-unit-types";
import { AuditLogUnitTypeTrail } from "./infrastructure/audit-log.unit-type-audit-trail";
import { PrismaUnitTypeRepository } from "./infrastructure/prisma-unit-type.repository";
import { PrismaUnitTypeTransactions } from "./infrastructure/prisma.unit-type-transactions";
import { UnitTypeController } from "./presentation/unit-type.controller";

/**
 * THE UNIT-TYPE MODULE (core, issue #105): every unit-type route of both mounts. The shape is FacilityModule's
 * (#103/#104): the controller gets the application services by token, never an infrastructure class; the services
 * get their ports bound here to the infrastructure that implements them. Each write runs its row and its audit row
 * in ONE transaction through UNIT_TYPE_TRANSACTIONS (#146 items 4 and 5).
 *
 * Whether a Company may write is platform's answer, and core reads only kernel (src/architecture/areas.ts), so the
 * composition root passes that port in (register's argument). The guard chain in front of the routes is the
 * composition root's too, exactly as the Express router files - not the controller - owned it.
 */
@Module({})
export class UnitTypeModule {
  static register(ports: { companyWritability: CompanyWritability }): DynamicModule {
    const creates = (S: new (r: UnitTypeRepository, t: UnitTypeTransactions, w: CompanyWritability) => unknown) => ({
      useFactory: (r: UnitTypeRepository, t: UnitTypeTransactions, w: CompanyWritability) => new S(r, t, w),
      inject: [UNIT_TYPE_REPOSITORY, UNIT_TYPE_TRANSACTIONS, COMPANY_WRITABILITY],
    });
    const edits = (S: new (t: UnitTypeTransactions, w: CompanyWritability) => unknown) => ({
      useFactory: (t: UnitTypeTransactions, w: CompanyWritability) => new S(t, w),
      inject: [UNIT_TYPE_TRANSACTIONS, COMPANY_WRITABILITY],
    });
    return {
      module: UnitTypeModule,
      controllers: [UnitTypeController],
      providers: [
        PrismaUnitTypeRepository,
        AuditLogUnitTypeTrail,
        { provide: UNIT_TYPE_REPOSITORY, useExisting: PrismaUnitTypeRepository },
        { provide: UNIT_TYPE_AUDIT_TRAIL, useExisting: AuditLogUnitTypeTrail },
        PrismaUnitTypeTransactions,
        { provide: UNIT_TYPE_TRANSACTIONS, useExisting: PrismaUnitTypeTransactions },
        { provide: COMPANY_WRITABILITY, useValue: ports.companyWritability },
        { provide: CREATE_UNIT_TYPE, ...creates(CreateUnitType) },
        { provide: BULK_CREATE_UNIT_TYPES, ...creates(BulkCreateUnitTypes) },
        { provide: UPDATE_UNIT_TYPE, ...edits(UpdateUnitType) },
        { provide: DELETE_UNIT_TYPE, ...edits(DeleteUnitType) },
        { provide: LIST_UNIT_TYPES, useFactory: (r: UnitTypeRepository) => new ListUnitTypes(r), inject: [UNIT_TYPE_REPOSITORY] },
        { provide: GET_UNIT_TYPE, useFactory: (r: UnitTypeRepository) => new GetUnitType(r), inject: [UNIT_TYPE_REPOSITORY] },
      ],
    };
  }
}
