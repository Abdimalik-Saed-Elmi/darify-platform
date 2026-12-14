import { Module, type DynamicModule } from "@nestjs/common";
import { COMPANY_WRITABILITY, type CompanyWritability } from "./application/unit-access";
import {
  UNIT_AUDIT_TRAIL,
  UNIT_COMPANY_CURRENCY,
  UNIT_PICTURE_STORE,
  UNIT_PLAN_LIMITS,
  UNIT_PM_FACTS,
  UNIT_REPOSITORY,
  UNIT_TRANSACTIONS,
  type CompanyCurrency,
  type UnitAuditTrail,
  type UnitPictureStore,
  type UnitPlanLimits,
  type UnitPmFacts,
  type UnitRepository,
  type UnitTransactions,
} from "./application/unit-ports";
import { BULK_CREATE_UNITS, BulkCreateUnits, CREATE_UNIT, CreateUnit } from "./application/create-units";
import { BULK_ASSIGN_UNIT_TYPE, BulkAssignUnitType, DELETE_UNIT, DeleteUnit, UPDATE_UNIT, UpdateUnit } from "./application/edit-units";
import { GET_BUILDING_UNIT, GET_COMPANY_UNIT, GetBuildingUnit, GetCompanyUnit, LIST_BUILDING_UNITS, LIST_COMPANY_UNITS, ListBuildingUnits, ListCompanyUnits } from "./application/read-units";
import { UPLOAD_UNIT_GALLERY, UPLOAD_UNIT_IMAGE, UploadUnitGallery, UploadUnitImage } from "./application/unit-pictures";
import { AuditLogUnitTrail } from "./infrastructure/audit-log.unit-audit-trail";
import { PrismaUnitRepository } from "./infrastructure/prisma-unit.repository";
import { PrismaUnitTransactions } from "./infrastructure/prisma-unit-transactions";
import { SpacesUnitPictureStore } from "./infrastructure/spaces-unit-picture-store";
import { UnitController } from "./presentation/unit.controller";

/** The ports core may not answer itself: handed in by the composition root (src/routes/nest/ported-routes.ts). */
export type UnitModulePorts = {
  /** platform: may the Company write (requireWritableCompany's answer, asked again in the services). */
  companyWritability: CompanyWritability;
  /** pm: occupancy, the Units outside a PM period, maintenance, the Unit page's Lease half (ADR-005). */
  pmFacts: UnitPmFacts;
  /** billing (through the root): the subscription's unit limit. */
  planLimits: UnitPlanLimits;
  /** platform: the Company's currency (kernel split K-C6). */
  companyCurrency: CompanyCurrency;
};

/**
 * THE UNIT MODULE (core, issue #108): every unit route of the three building-unit registrations and of /units on
 * both mounts. The shape is UnitTypeModule's (#105): the controller gets the application services by token, never
 * an infrastructure class; the services get their ports bound here - core's own to ./infrastructure, the rest to
 * what the composition root hands in (register's argument), as BuildingModule takes pm's dependents (#107).
 * A write that must be one transaction - a Unit with the lock on its type; PUT and bulk-assign with their audit row
 * (#155) - runs through UNIT_TRANSACTIONS, as the unit type's writes do (#146).
 */
@Module({})
export class UnitModule {
  static register(ports: UnitModulePorts): DynamicModule {
    const R = UNIT_REPOSITORY;
    const A = UNIT_AUDIT_TRAIL;
    const W = COMPANY_WRITABILITY;
    const P = UNIT_PM_FACTS;
    const L = UNIT_PLAN_LIMITS;
    const T = UNIT_TRANSACTIONS;
    return {
      module: UnitModule,
      controllers: [UnitController],
      providers: [
        PrismaUnitRepository,
        AuditLogUnitTrail,
        SpacesUnitPictureStore,
        { provide: R, useExisting: PrismaUnitRepository },
        { provide: A, useExisting: AuditLogUnitTrail },
        PrismaUnitTransactions,
        { provide: T, useExisting: PrismaUnitTransactions },
        { provide: UNIT_PICTURE_STORE, useExisting: SpacesUnitPictureStore },
        { provide: W, useValue: ports.companyWritability },
        { provide: P, useValue: ports.pmFacts },
        { provide: L, useValue: ports.planLimits },
        { provide: UNIT_COMPANY_CURRENCY, useValue: ports.companyCurrency },
        { provide: CREATE_UNIT, useFactory: (r: UnitRepository, a: UnitAuditTrail, t: UnitTransactions, w: CompanyWritability, l: UnitPlanLimits) => new CreateUnit(r, a, t, w, l), inject: [R, A, T, W, L] },
        { provide: BULK_CREATE_UNITS, useFactory: (r: UnitRepository, a: UnitAuditTrail, t: UnitTransactions, w: CompanyWritability, l: UnitPlanLimits) => new BulkCreateUnits(r, a, t, w, l), inject: [R, A, T, W, L] },
        { provide: UPDATE_UNIT, useFactory: (r: UnitRepository, t: UnitTransactions, w: CompanyWritability, p: UnitPmFacts) => new UpdateUnit(r, t, w, p), inject: [R, T, W, P] },
        { provide: DELETE_UNIT, useFactory: (r: UnitRepository, a: UnitAuditTrail, w: CompanyWritability, p: UnitPmFacts) => new DeleteUnit(r, a, w, p), inject: [R, A, W, P] },
        { provide: BULK_ASSIGN_UNIT_TYPE, useFactory: (r: UnitRepository, t: UnitTransactions, w: CompanyWritability) => new BulkAssignUnitType(r, t, w), inject: [R, T, W] },
        { provide: LIST_BUILDING_UNITS, useFactory: (r: UnitRepository, p: UnitPmFacts) => new ListBuildingUnits(r, p), inject: [R, P] },
        { provide: GET_BUILDING_UNIT, useFactory: (r: UnitRepository, p: UnitPmFacts) => new GetBuildingUnit(r, p), inject: [R, P] },
        { provide: LIST_COMPANY_UNITS, useFactory: (r: UnitRepository, p: UnitPmFacts) => new ListCompanyUnits(r, p), inject: [R, P] },
        { provide: GET_COMPANY_UNIT, useFactory: (r: UnitRepository, p: UnitPmFacts, c: CompanyCurrency) => new GetCompanyUnit(r, p, c), inject: [R, P, UNIT_COMPANY_CURRENCY] },
        { provide: UPLOAD_UNIT_IMAGE, useFactory: (r: UnitRepository, s: UnitPictureStore, w: CompanyWritability) => new UploadUnitImage(r, s, w), inject: [R, UNIT_PICTURE_STORE, W] },
        { provide: UPLOAD_UNIT_GALLERY, useFactory: (r: UnitRepository, s: UnitPictureStore, w: CompanyWritability) => new UploadUnitGallery(r, s, w), inject: [R, UNIT_PICTURE_STORE, W] },
      ],
    };
  }
}
