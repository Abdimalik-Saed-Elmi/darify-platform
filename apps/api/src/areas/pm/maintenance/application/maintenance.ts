import type { MaintenanceActor } from "../domain/maintenance";

/**
 * THE APPLICATION SERVICES OF PROPERTY MANAGEMENT'S MAINTENANCE REQUESTS ON NESTJS (issue #163, P2-13): the fifteen
 * writes and the ten reads of the five registrations (/maintenance-requests on both mounts, and a Building's requests
 * on /admin/buildings, its /admin/branches alias and /manager/buildings).
 *
 * Phase 2 preserves Express behaviour: each handler's checks, in their order, are the presentation layer's (it is
 * where the Express handlers made them); every database call they made is one call of this port, which the module
 * binds to its Prisma infrastructure. These services add nothing to the calls, so a job that calls them is held to
 * exactly what the route is.
 */

/** The relations a read or a write answers with - the three `include`s of the two deleted controllers. */
export type MaintenanceView =
  /** MaintenanceCompanyController's maintenanceIncludes: building, reportedBy, assignedTo, unit. */
  | "company"
  /** BuildingMaintenanceController's reads and update: reportedBy, assignedTo, unit. */
  | "building"
  /** BuildingMaintenanceController's create: reportedBy, unit. */
  | "building-create";

/** A request's own columns, as the handlers read them back (no relation). */
export type MaintenanceRow = { id: string; title: string; buildingId: string; companyId: string } & Record<string, unknown>;

/** A list or lookup filter, built by the handler exactly as the Express handler built its Prisma `where`. */
export type MaintenanceWhere = Record<string, unknown>;

export type MaintenanceCreate = {
  title: string;
  description: string | null;
  priority?: string;
  unitId?: string;
  scheduledAt?: Date;
  companyId: string;
  buildingId: string;
  reportedById: string;
};

export type MaintenanceAudit = {
  action: "CREATE" | "UPDATE" | "DELETE";
  entityType: "MAINTENANCE_REQUEST";
  entityId: string;
  oldData?: unknown;
  newData?: unknown;
  description: string;
  ipAddress?: string;
  userAgent?: string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  userRole?: string;
  companyId: string;
  metadata: { buildingId: string };
};

export interface MaintenanceStore {
  /** building-access assertBuildingInCompany, and the create handlers' own Building lookup: a live Building of the Company. */
  buildingInCompany(buildingId: string, companyId: string): Promise<boolean>;
  /** The handlers' Unit check: a live Unit of that Building and Company. */
  unitInBuilding(unitId: string, buildingId: string, companyId: string): Promise<boolean>;
  /** The handlers' assertUserInCompany: a live User of the Company. */
  userInCompany(userId: string, companyId: string): Promise<boolean>;
  list(where: MaintenanceWhere, view: MaintenanceView, page: { skip: number; take: number }): Promise<unknown[]>;
  /** findFirst with the view's relations (a read), or with none (`view` null: the existing row an edit starts from). */
  findOne(where: MaintenanceWhere, view: MaintenanceView | null): Promise<MaintenanceRow | null>;
  create(data: MaintenanceCreate, view: MaintenanceView): Promise<MaintenanceRow>;
  update(id: string, data: Record<string, unknown>, view: MaintenanceView): Promise<MaintenanceRow>;
  markDeleted(id: string): Promise<void>;
  audit(entry: MaintenanceAudit): Promise<void>;
  /** The staff alerts, DETACHED as the handlers left them (`void send...`): best-effort, never awaited, never throws. */
  alertCreated(row: MaintenanceRow, actorUserId: string | undefined): void;
  alertUpdated(before: MaintenanceRow, after: MaintenanceRow, actorUserId: string | undefined): void;
  /** The costs read's first lookup: the live request's id and Building, or null. */
  costRef(companyId: string, maintenanceId: string): Promise<{ id: string; buildingId: string } | null>;
  /** The costs read after its scope check: supplies with their draw cost, non-cancelled Expenses, and the summary. */
  costs(companyId: string, maintenanceRequestId: string): Promise<unknown>;
}

export const MAINTENANCE_STORE = Symbol("MAINTENANCE_STORE");
export const MAINTENANCE_REQUESTS = Symbol("MAINTENANCE_REQUESTS");

export class MaintenanceRequests {
  constructor(private readonly store: MaintenanceStore) {}

  buildingInCompany(buildingId: string, companyId: string): Promise<boolean> {
    return this.store.buildingInCompany(buildingId, companyId);
  }
  unitInBuilding(unitId: string, buildingId: string, companyId: string): Promise<boolean> {
    return this.store.unitInBuilding(unitId, buildingId, companyId);
  }
  userInCompany(userId: string, companyId: string): Promise<boolean> {
    return this.store.userInCompany(userId, companyId);
  }
  list(where: MaintenanceWhere, view: MaintenanceView, page: { skip: number; take: number }): Promise<unknown[]> {
    return this.store.list(where, view, page);
  }
  findOne(where: MaintenanceWhere, view: MaintenanceView | null): Promise<MaintenanceRow | null> {
    return this.store.findOne(where, view);
  }
  /** Create, audit, then the detached alerts - the order of the Express handlers (the audit is awaited; a failure is a 500 after the row). */
  async create(data: MaintenanceCreate, view: MaintenanceView, audit: (row: MaintenanceRow) => MaintenanceAudit, actor: MaintenanceActor): Promise<MaintenanceRow> {
    const row = await this.store.create(data, view);
    await this.store.audit(audit(row));
    this.store.alertCreated(row, actor.id);
    return row;
  }
  /** Update, audit, then the detached alerts. */
  async update(
    existing: MaintenanceRow,
    data: Record<string, unknown>,
    view: MaintenanceView,
    audit: (row: MaintenanceRow) => MaintenanceAudit,
    actor: MaintenanceActor,
  ): Promise<MaintenanceRow> {
    const row = await this.store.update(existing.id, data, view);
    await this.store.audit(audit(row));
    this.store.alertUpdated(existing, row, actor.id);
    return row;
  }
  /** Mark deleted, then audit. Nothing else changes: no Expense, InventoryUsage or Stock Batch draw (observed, core-writes MR3). */
  async remove(id: string, audit: MaintenanceAudit): Promise<void> {
    await this.store.markDeleted(id);
    await this.store.audit(audit);
  }
  costRef(companyId: string, maintenanceId: string): Promise<{ id: string; buildingId: string } | null> {
    return this.store.costRef(companyId, maintenanceId);
  }
  costs(companyId: string, maintenanceRequestId: string): Promise<unknown> {
    return this.store.costs(companyId, maintenanceRequestId);
  }
}
