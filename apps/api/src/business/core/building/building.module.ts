import { Module, type DynamicModule } from "@nestjs/common";
import { BUILDING_AUDIT_TRAIL, BUILDING_COMPANY_WRITABILITY, BUILDING_REPOSITORY, type BuildingCompanyWritability } from "./application/building-access";
import {
  TOGGLE_BUILDING_STATUS,
  ToggleBuildingStatus,
  type BuildingStatusAuditTrail,
  type BuildingStatusRepository,
} from "./application/toggle-building-status";
import {
  DELETE_BUILDING,
  DeleteBuilding,
  type BuildingDeletionAuditTrail,
  type BuildingDeletionRepository,
  type BuildingPmDependents,
} from "./application/delete-building";
import { UPDATE_BUILDING, UpdateBuilding, type BuildingEditAuditTrail, type BuildingEditRepository } from "./application/update-building";
import {
  BUILDING_PLAN_LIMITS,
  CREATE_BUILDING,
  CreateBuilding,
  type BuildingPlanLimits,
  type BuildingRegistrationAuditTrail,
  type BuildingRegistrationRepository,
} from "./application/create-building";
import {
  BUILDING_PICTURE_STORE,
  UPLOAD_BUILDING_COVER,
  UPLOAD_BUILDING_GALLERY,
  UploadBuildingCover,
  UploadBuildingGallery,
  type BuildingPictureRepository,
  type BuildingPictureStore,
} from "./application/upload-building-pictures";
import { ObjectStoreBuildingPictures } from "./infrastructure/object-store.building-pictures";
import { AuditLogBuildingTrail } from "./infrastructure/audit-log.building-audit-trail";
import { PrismaBuildingRepository } from "./infrastructure/prisma-building.repository";
import { BuildingController } from "./presentation/building.controller";
import { BuildingReadsController } from "./presentation/building-reads.controller";
import { BUILDING_READ_HANDLERS, type BuildingReadHandlers } from "./application/building-reads";
import { getAllBuildings, getBuildingById, getBuildingLocation, getBuildingReport } from "@/controller/admin/building/BuildingController";
import { makeBuildingBusinessesHandler } from "@/controller/admin/building/BuildingBusinessesController";
import type { BuildingBusinessesDeps } from "@/business/core/building-businesses";

/** ADR-060: the reads' handlers, bound to their port by token. The three businesses' period readers are the composition root's. */
export const buildingReadHandlers = (businesses: BuildingBusinessesDeps): BuildingReadHandlers =>
  ({ getAllBuildings, getBuildingById, getBuildingLocation, getBuildingReport, getBuildingBusinesses: makeBuildingBusinessesHandler(businesses) }) as unknown as BuildingReadHandlers;

/**
 * THE BUILDING MODULE (core), issue #107 - the shape of the Facility module (src/business/core/facility). It
 * wires its own layers: the controller (presentation) gets the application services by token, never an
 * infrastructure class; each service gets its ports bound here to the infrastructure that implements them.
 *
 * Three ports are NOT core's to implement: whether a Company may write is platform's answer, what pm still
 * has on a Building (staff, maintenance) is pm's, and the subscription's limits (#109) are billing's; core reads
 * only kernel (src/architecture/areas.ts). The composition root passes them in (register's argument), and with them what
 * the "Businesses" read asks of the three businesses (ADR-060).
 *
 * The module registers the routes and nothing in front of them: the guard chain is the composition root's,
 * exactly as the Express router files (src/routes/admin/index.ts, Manager.Routes.ts) - not the controller -
 * owned it.
 */
@Module({})
export class BuildingModule {
  static register(ports: { companyWritability: BuildingCompanyWritability; pmDependents: BuildingPmDependents; planLimits: BuildingPlanLimits; businesses: BuildingBusinessesDeps }): DynamicModule {
    return {
      module: BuildingModule,
      controllers: [BuildingController, BuildingReadsController],
      providers: [
        { provide: BUILDING_READ_HANDLERS, useValue: buildingReadHandlers(ports.businesses) },
        { provide: BUILDING_REPOSITORY, useClass: PrismaBuildingRepository },
        { provide: BUILDING_AUDIT_TRAIL, useClass: AuditLogBuildingTrail },
        { provide: BUILDING_COMPANY_WRITABILITY, useValue: ports.companyWritability },
        { provide: BUILDING_PICTURE_STORE, useClass: ObjectStoreBuildingPictures },
        { provide: BUILDING_PLAN_LIMITS, useValue: ports.planLimits },
        {
          provide: CREATE_BUILDING,
          useFactory: (r: BuildingRegistrationRepository, a: BuildingRegistrationAuditTrail, w: BuildingCompanyWritability, p: BuildingPlanLimits) => new CreateBuilding(r, a, w, p),
          inject: [BUILDING_REPOSITORY, BUILDING_AUDIT_TRAIL, BUILDING_COMPANY_WRITABILITY, BUILDING_PLAN_LIMITS],
        },
        {
          provide: TOGGLE_BUILDING_STATUS,
          useFactory: (r: BuildingStatusRepository, a: BuildingStatusAuditTrail, w: BuildingCompanyWritability) => new ToggleBuildingStatus(r, a, w),
          inject: [BUILDING_REPOSITORY, BUILDING_AUDIT_TRAIL, BUILDING_COMPANY_WRITABILITY],
        },
        {
          provide: DELETE_BUILDING,
          useFactory: (r: BuildingDeletionRepository, a: BuildingDeletionAuditTrail, w: BuildingCompanyWritability) => new DeleteBuilding(r, a, w, ports.pmDependents),
          inject: [BUILDING_REPOSITORY, BUILDING_AUDIT_TRAIL, BUILDING_COMPANY_WRITABILITY],
        },
        {
          provide: UPDATE_BUILDING,
          useFactory: (r: BuildingEditRepository, a: BuildingEditAuditTrail, w: BuildingCompanyWritability) => new UpdateBuilding(r, a, w),
          inject: [BUILDING_REPOSITORY, BUILDING_AUDIT_TRAIL, BUILDING_COMPANY_WRITABILITY],
        },
        {
          provide: UPLOAD_BUILDING_COVER,
          useFactory: (r: BuildingPictureRepository, s: BuildingPictureStore, w: BuildingCompanyWritability) => new UploadBuildingCover(r, s, w),
          inject: [BUILDING_REPOSITORY, BUILDING_PICTURE_STORE, BUILDING_COMPANY_WRITABILITY],
        },
        {
          provide: UPLOAD_BUILDING_GALLERY,
          useFactory: (r: BuildingPictureRepository, s: BuildingPictureStore, w: BuildingCompanyWritability) => new UploadBuildingGallery(r, s, w),
          inject: [BUILDING_REPOSITORY, BUILDING_PICTURE_STORE, BUILDING_COMPANY_WRITABILITY],
        },
      ],
    };
  }
}
