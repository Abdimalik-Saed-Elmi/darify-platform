import { NextFunction, Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import { UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import type { ReportScope } from "@/services/report/types";
import { unitIdsOutsidePm } from "@/business/pm/pm-unit-scope";
import { answerRequestFault } from "@/lib/request-fault";
import { normalizeFileUrl } from "@/utils/tenant-identity-files";

/**
 * Manager scope: company + one or more buildings from StaffAssignment.
 * `unitIdsOutsidePm` is the request's own memo of `managerUnitIdsOutsidePm` (Brief 17), never set by a caller.
 */
export type ManagerScope = { companyId: string; buildingIds: string[]; unitIdsOutsidePm?: string[] };

declare global {
  namespace Express {
    interface Request {
      managerScope?: ManagerScope;
      /**
       * SECURITY #150 item 3: the ids of the Tenants a manager may see (managerTenantVisibleWhere), set
       * by `requireManagerVisibleTenantIds` on the manager mount for shop code, which may not import pm.
       */
      managerVisibleTenantIds?: string[];
    }
  }
}

export async function getManagerScopeOrRespond(
  req: AuthRequest,
  res: Response,
): Promise<ManagerScope | null> {
  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return null;

  const rawIds = req.user?.buildingIds ?? [];
  if (!rawIds.length) {
    res.status(403).json({
      success: false,
      error: "Manager not assigned to any building",
      code: "MANAGER_NO_BUILDING",
    });
    return null;
  }

  const buildings = await prisma.building.findMany({
    where: {
      id: { in: rawIds },
      companyId,
      isDeleted: false,
    },
    select: { id: true },
  });

  const buildingIds = buildings.map((b) => b.id);

  if (!buildingIds.length) {
    res.status(404).json({
      success: false,
      error: "Assigned building(s) not found",
      code: "BUILDING_NOT_FOUND",
    });
    return null;
  }

  return { companyId, buildingIds };
}

/**
 * Optional `buildingId` query narrows scope to one assigned building.
 * Returns `invalid` when the requested id is not in the assigned set.
 */
export function narrowManagerBuildingIds(
  assignedIds: string[],
  requestedBuildingId: unknown,
): { ids: string[] } | { invalid: true } {
  if (typeof requestedBuildingId !== "string" || !requestedBuildingId.trim()) {
    return { ids: assignedIds };
  }
  const b = requestedBuildingId.trim();
  if (!assignedIds.includes(b)) return { invalid: true };
  return { ids: [b] };
}

export async function requireManagerScope(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  // Phase 4 (the owner, 15 November 2026): "The request must end - with a refusal the client can
  // read - and the escape must reach the alarm store." This middleware is mounted router-wide
  // (routes/manager/Manager.Routes.ts), so a rejection here answered nothing on EVERY manager
  // route: Express 4 does not follow this promise and there is no error middleware. Catching it
  // also means the process-wide catch will never see it, so the alarm is raised here instead.
  let scope: ManagerScope | null;
  try {
    scope = await getManagerScopeOrRespond(req, res);
  } catch (fault) {
    await answerRequestFault(res, "requireManagerScope", fault);
    return;
  }
  if (!scope) return;
  req.managerScope = scope;
  // Outside the try on purpose: what the route itself throws is the route's to answer, and
  // answering it here would send a second response.
  next();
}

/**
 * Brief 17 (the owner's ruling of 13 November 2026): the Units of the manager's Buildings that are
 * NOT in Property Management today (business/pm/pm-unit-scope.ts). A building manager is Property
 * Management staff, so his lists leave them out. `[]` for an administrator (no manager scope), and
 * `[]` when none of the manager's Buildings has a Property Management period: the caller then adds
 * no clause and its query is the one it sent before. Read once per request.
 */
export async function managerUnitIdsOutsidePm(req: Request): Promise<string[]> {
  const scope = req.managerScope;
  if (!scope) return [];
  if (!scope.unitIdsOutsidePm) {
    scope.unitIdsOutsidePm = await unitIdsOutsidePm(prisma, scope.companyId, scope.buildingIds);
  }
  return scope.unitIdsOutsidePm;
}

/**
 * Brief 17: the Units a NEW LEASE may not be offered on, for the lease form's unit pickers. A manager:
 * his Buildings' Units outside Property Management. An administrator: the Company's (his Units
 * register stays whole; only the lease picker, a Property Management screen, leaves them out).
 */
export async function leaseUnitIdsOutsidePm(req: Request, companyId: string): Promise<string[]> {
  if (req.managerScope) return managerUnitIdsOutsidePm(req);
  return unitIdsOutsidePm(prisma, companyId, null);
}

export function denyIfManagerBuildingDenied(
  req: Request,
  res: Response,
  buildingId: string | null | undefined,
): boolean {
  const ids = req.managerScope?.buildingIds;
  if (!ids) return false;
  if (!buildingId || !ids.includes(buildingId)) {
    res.status(403).json({
      success: false,
      error: "Building not in your assignments",
      code: "BUILDING_ACCESS_DENIED",
    });
    return true;
  }
  return false;
}

/** Prisma `buildingId` filter for list queries. `denied` when a requested id is out of scope. */
export function managerBuildingIdFilter(
  req: Request,
  requestedBuildingId?: string | null,
):
  | { denied: true }
  | { value?: string | { in: string[] } } {
  const ids = req.managerScope?.buildingIds;
  if (!ids) {
    return requestedBuildingId
      ? { value: requestedBuildingId }
      : {};
  }
  if (requestedBuildingId) {
    if (!ids.includes(requestedBuildingId)) return { denied: true };
    return { value: requestedBuildingId };
  }
  return { value: ids.length === 1 ? ids[0] : { in: ids } };
}

export function applyManagerBuildingId<T extends { buildingId?: unknown }>(
  req: Request,
  res: Response,
  where: T,
  requestedBuildingId?: string | null,
): T | null {
  const filtered = managerBuildingIdFilter(req, requestedBuildingId);
  if ("denied" in filtered) {
    denyIfManagerBuildingDenied(req, res, requestedBuildingId ?? null);
    return null;
  }
  if (filtered.value !== undefined) {
    where.buildingId = filtered.value;
  }
  return where;
}

export async function denyIfManagerUnitDenied(
  req: Request,
  res: Response,
  unitId: string | null | undefined,
): Promise<boolean> {
  if (!req.managerScope) return false;
  if (!unitId) {
    return denyIfManagerBuildingDenied(req, res, null);
  }
  const unit = await prisma.unit.findFirst({
    where: { id: unitId, isDeleted: false },
    select: { buildingId: true },
  });
  return denyIfManagerBuildingDenied(req, res, unit?.buildingId);
}

export async function denyIfManagerLeaseDenied(
  req: Request,
  res: Response,
  leaseId: string | null | undefined,
): Promise<boolean> {
  if (!req.managerScope) return false;
  if (!leaseId) {
    return denyIfManagerBuildingDenied(req, res, null);
  }
  const lease = await prisma.lease.findFirst({
    where: { id: leaseId, isDeleted: false },
    select: { unit: { select: { buildingId: true } } },
  });
  return denyIfManagerBuildingDenied(req, res, lease?.unit.buildingId);
}

/**
 * SECURITY #124: the Building of an Invoice a manager names by id, else its Unit's. An id that is no live
 * Invoice of the Company is not refused here: the handler answers its own 404.
 */
export async function denyIfManagerInvoiceDenied(
  req: Request,
  res: Response,
  companyId: string,
  invoiceId: string,
): Promise<boolean> {
  if (!req.managerScope) return false;
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, companyId, isDeleted: false },
    select: invoicePlaceSelect,
  });
  if (!invoice) return false;
  return denyIfManagerBuildingDenied(req, res, invoiceBuildingId(invoice));
}

const invoicePlaceSelect = {
  buildingId: true,
  unit: { select: { buildingId: true } },
} satisfies Prisma.InvoiceSelect;
const paymentPlaceSelect = {
  unit: { select: { buildingId: true } },
  invoice: { select: invoicePlaceSelect },
} satisfies Prisma.FinancialPaymentSelect;

/** The Building of an Invoice: its own, else its Unit's. */
function invoiceBuildingId(invoice: Prisma.InvoiceGetPayload<{ select: typeof invoicePlaceSelect }>): string | null {
  return invoice.buildingId ?? invoice.unit?.buildingId ?? null;
}

/** The Building of a Payment: its Invoice's; with no Invoice, its Unit's; with neither, none. The one rule for it. */
function paymentBuildingId(payment: Prisma.FinancialPaymentGetPayload<{ select: typeof paymentPlaceSelect }>): string | null {
  return (payment.invoice && invoiceBuildingId(payment.invoice)) ?? payment.unit?.buildingId ?? null;
}

/**
 * SECURITY #124: a Payment a manager names by id must be in one of his Buildings (`paymentBuildingId`); one in no
 * Building is refused. An id that is no live Payment of the Company is left to the handler, as above.
 * `orCancelled` is for the handler that also opens a cancelled Payment.
 */
export async function denyIfManagerPaymentDenied(
  req: Request,
  res: Response,
  companyId: string,
  paymentId: string,
  opts: { orCancelled?: boolean } = {},
): Promise<boolean> {
  if (!req.managerScope) return false;
  const payment = await prisma.financialPayment.findFirst({
    where: {
      id: paymentId,
      companyId,
      ...(opts.orCancelled ? { OR: [{ isDeleted: false }, { cancelledAt: { not: null } }] } : { isDeleted: false }),
    },
    select: paymentPlaceSelect,
  });
  if (!payment) return false;
  return denyIfManagerBuildingDenied(req, res, paymentBuildingId(payment));
}

/** The ids of a Tenant's live Invoices and Payments that are in these Buildings, for the tenant reports. */
export async function tenantMoneyInBuildings(
  companyId: string,
  tenantId: string,
  buildingIds: string[],
): Promise<{ invoiceIds: string[]; paymentIds: string[] }> {
  const where = { companyId, tenantId, isDeleted: false };
  const [invoices, payments] = await Promise.all([
    prisma.invoice.findMany({ where, select: { id: true, ...invoicePlaceSelect } }),
    prisma.financialPayment.findMany({ where, select: { id: true, ...paymentPlaceSelect } }),
  ]);
  const inside = (buildingId: string | null) => !!buildingId && buildingIds.includes(buildingId);
  return {
    invoiceIds: invoices.filter((i) => inside(invoiceBuildingId(i))).map((i) => i.id),
    paymentIds: payments.filter((p) => inside(paymentBuildingId(p))).map((p) => p.id),
  };
}

const documentPlaceSelect = {
  buildingId: true,
  unitId: true,
  unit: { select: { buildingId: true } },
  leaseId: true,
  lease: { select: { unit: { select: { buildingId: true } } } },
} satisfies Prisma.DocumentSelect;

/** Every Lease, Unit and Building a Document is tied to is in these Buildings; so is one tied to none. */
function documentInBuildings(d: Prisma.DocumentGetPayload<{ select: typeof documentPlaceSelect }>, buildingIds: string[]): boolean {
  const inside = (buildingId: string | null | undefined) => !!buildingId && buildingIds.includes(buildingId);
  return (!d.buildingId || inside(d.buildingId)) && (!d.unitId || inside(d.unit?.buildingId)) && (!d.leaseId || inside(d.lease?.unit?.buildingId));
}

/**
 * Whether a file is not given to a manager of these Buildings as this Tenant's picture: it is the file of a live Document
 * tied to a Lease, a Unit or a Building outside them, and not also of a Document he is given - one tied inside them, or one
 * of this Tenant's own that is tied to none. For the Tenants named only.
 */
export async function pictureWithheldFrom(companyId: string, tenantIds: string[], buildingIds: string[]): Promise<(tenantId: string, url: string) => boolean> {
  const documents = await prisma.document.findMany({
    where: { companyId, isDeleted: false, OR: [{ tenantId: { in: tenantIds } }, { leaseId: { not: null } }, { unitId: { not: null } }, { buildingId: { not: null } }] },
    select: { url: true, tenantId: true, ...documentPlaceSelect },
  });
  const [outside, inside, own] = [new Set<string>(), new Set<string>(), new Set<string>()];
  for (const d of documents) {
    const key = normalizeFileUrl(d.url);
    if (!documentInBuildings(d, buildingIds)) outside.add(key);
    else if (d.leaseId || d.unitId || d.buildingId) inside.add(key);
    else own.add(`${d.tenantId} ${key}`);
  }
  return (tenantId, url) => {
    const key = normalizeFileUrl(url);
    return outside.has(key) && !inside.has(key) && !own.has(`${tenantId} ${key}`);
  };
}

/**
 * The ids of these Tenants' live Documents that a manager of these Buildings is given: one tied to a Lease, a Unit or a
 * Building only when each of them is in his Buildings; one tied to none (the Tenant's own, such as an identity paper) always.
 */
export async function tenantDocumentIdsInBuildings(
  companyId: string,
  tenantIds: string[],
  buildingIds: string[],
): Promise<string[]> {
  return documentIdsInBuildings({ companyId, tenantId: { in: tenantIds } }, buildingIds);
}

/** The ids of the live Documents of this `where` that a manager of these Buildings is given, by the same rule. */
export async function documentIdsInBuildings(where: Prisma.DocumentWhereInput, buildingIds: string[]): Promise<string[]> {
  const documents = await prisma.document.findMany({
    where: { ...where, isDeleted: false },
    select: { id: true, ...documentPlaceSelect },
  });
  return documents.filter((d) => documentInBuildings(d, buildingIds)).map((d) => d.id);
}

/** Owner Payouts, Owner Top-ups and deleting an Owner are for administrators: anyone else gets the 403. */
export function denyUnlessAdministrator(req: Request, res: Response, error: string): boolean {
  if ((req as AuthRequest).user?.role === UserRole.ADMIN) return false;
  res.status(403).json({ success: false, error, code: "INSUFFICIENT_PERMISSIONS" });
  return true;
}

/** The current Ownerships that are in a manager's Buildings; undefined for an administrator. */
export function managerOwnershipWhere(req: Request): Prisma.OwnershipWhereInput | undefined {
  const ids = req.managerScope?.buildingIds;
  if (!ids) return undefined;
  return { isDeleted: false, isActive: true, unit: { isDeleted: false, buildingId: { in: ids } } };
}

/**
 * A manager reaches an Owner only when the Owner has a Unit in one of his Buildings now. `orNew` also admits an Owner
 * with no Ownership and no Owner Ledger entry anywhere, so that a manager can finish setting up one he has just created.
 * undefined for an administrator.
 */
async function managerReachesOwner(req: Request, companyId: string, ownerId: string, orNew: boolean): Promise<boolean | undefined> {
  const inScope = managerOwnershipWhere(req);
  if (!inScope) return undefined;
  const ownership = await prisma.ownership.findFirst({ where: { ...inScope, companyId, ownerId }, select: { id: true } });
  if (ownership) return true;
  if (!orNew) return false;
  const where = { companyId, ownerId, isDeleted: false };
  const [anyOwnership, anyEntry] = await Promise.all([
    prisma.ownership.findFirst({ where, select: { id: true } }),
    prisma.ownerLedgerTransaction.findFirst({ where, select: { id: true } }),
  ]);
  return !anyOwnership && !anyEntry;
}

/** The 403 for an Owner a manager does not reach (`managerReachesOwner`). */
export async function denyIfManagerOwnerDenied(
  req: Request,
  res: Response,
  companyId: string,
  ownerId: string,
  opts: { orNew?: boolean } = {},
): Promise<boolean> {
  const reaches = await managerReachesOwner(req, companyId, ownerId, !!opts.orNew);
  if (reaches !== false) return false;
  return denyIfManagerBuildingDenied(req, res, null);
}

/**
 * The Owners a manager's Owners list holds: those `managerReachesOwner` admits with `orNew` (a Unit in his Buildings
 * now, or no Ownership and no Owner Ledger entry at all). undefined for an administrator.
 */
export function managerOwnerListWhere(req: Request): Prisma.UserWhereInput | undefined {
  const inScope = managerOwnershipWhere(req);
  if (!inScope) return undefined;
  // none FIRST: the MongoDB $lookup-alias rule of managerTenantVisibleWhere. Do not reorder.
  return {
    OR: [
      { ownerships: { none: { isDeleted: false } }, ownerLedgerTransactions: { none: { isDeleted: false } } },
      { ownerships: { some: inScope } },
    ],
  };
}

/**
 * Linking an existing Owner to a Unit (a new Ownership, an assignment, a lease that assigns its Unit's Owner): a manager
 * may link an Owner he reaches (`managerReachesOwner` with `orNew`); an Owner of another Building is linked by an
 * administrator. An id that is no live Owner of the Company is left to the caller, which answers as before.
 */
export async function denyIfManagerOwnerLinkDenied(
  req: Request,
  res: Response,
  companyId: string,
  ownerId: string | null | undefined,
): Promise<boolean> {
  if (!req.managerScope || !ownerId) return false;
  const owner = await prisma.user.findFirst({
    where: { id: ownerId, companyId, role: UserRole.PROPERTY_OWNER, isDeleted: false },
    select: { id: true },
  });
  if (!owner) return false;
  if ((await managerReachesOwner(req, companyId, ownerId, true)) !== false) return false;
  return denyUnlessAdministrator(req, res, "Only an admin can link an owner of another building to a unit");
}

/**
 * Owner Ledger rows as a manager is shown them: without `runningBalance`, which counts the Owner's other Buildings
 * (owner's ruling, 20 Dec 2026). The field is left out, not zeroed. Unchanged for an administrator.
 */
export function ownerLedgerRowsFor<T extends { runningBalance: number }>(
  req: Request,
  rows: T[],
): Array<Omit<T, "runningBalance"> & { runningBalance?: number }> {
  if (!req.managerScope) return rows;
  return rows.map((row) => {
    const shown: Omit<T, "runningBalance"> & { runningBalance?: number } = { ...row };
    delete shown.runningBalance;
    return shown;
  });
}

/** An Owner's login (its role, password, status and deletion) is changed by an administrator, not by a manager. */
export function denyIfManagerOwnerLogin(req: Request, res: Response, role: UserRole): boolean {
  if (!req.managerScope || role !== UserRole.PROPERTY_OWNER) return false;
  return denyUnlessAdministrator(req, res, "Only an admin can change or delete an owner's login");
}

/**
 * Staff logins (administrators and managers) are for administrators only (the owner, 21 December 2026): on the manager
 * mount, adding, editing, setting the password of, switching off, deleting or changing the second step of one is refused.
 * A manager manages the Tenant and Owner logins of their own Buildings.
 */
export const STAFF_LOGIN_ROLES: readonly UserRole[] = [UserRole.ADMIN, UserRole.MANAGER, UserRole.GLOBAL_ADMIN];
export const MANAGER_STAFF_LOGIN_REFUSAL = "Only an admin can add, change or delete a staff login";
export function denyIfManagerStaffLogin(req: Request, res: Response, role: unknown): boolean {
  if (!req.managerScope || !STAFF_LOGIN_ROLES.includes(role as UserRole)) return false;
  return denyUnlessAdministrator(req, res, MANAGER_STAFF_LOGIN_REFUSAL);
}

/**
 * The filter of a manager with no Buildings. No scope at all is an administrator, and has no filter; an empty list is a
 * manager who may see nothing. In `AND`, so that an `id` the caller adds beside it does not replace it.
 */
const matchesNothing = () => ({ AND: [{ id: { in: [] as string[] } }] });

export function managerLeaseUnitWhere(
  req: Request,
): Prisma.LeaseWhereInput | undefined {
  const ids = req.managerScope?.buildingIds;
  if (!ids) return undefined;
  if (!ids.length) return matchesNothing();
  return {
    unit: {
      isDeleted: false,
      buildingId: ids.length === 1 ? ids[0] : { in: ids },
    },
  };
}

export function managerTenantVisibleWhere(
  req: Request,
): Prisma.TenantWhereInput | undefined {
  const ids = req.managerScope?.buildingIds;
  if (!ids) return undefined;
  if (!ids.length) return matchesNothing();
  const buildingId = ids.length === 1 ? ids[0] : { in: ids };
  // THE ORDER OF THE TWO ARMS IS LOAD-BEARING ON MongoDB (SECURITY #26 review, 6 Dec 2026). Prisma
  // 6.12's MongoDB connector emits one $lookup per arm into the SAME alias (`LeaseTenantToTenant`), and
  // the later stage overwrites the earlier. With `some` first, the `none` arm's lookup (which joins no
  // Unit) won, and the `some` arm's `$size: "$$elem.LeaseToUnit"` read a missing field: every manager
  // request through this filter answered 500 on MongoDB (issue #25) unless the tenant had no lease.
  // With `none` first, the `some` arm's lookup - the one that also joins Lease -> Unit - is the one
  // that survives, and the `none` arm only reads fields that lookup carries too. PostgreSQL does not
  // care. Pinned by src/utils/manager-scope-arms.mongo.test.ts: do not reorder these arms.
  return {
    OR: [
      {
        leaseTenants: {
          none: { isDeleted: false, lease: { isDeleted: false } },
        },
      },
      {
        leaseTenants: {
          some: {
            isDeleted: false,
            lease: {
              isDeleted: false,
              unit: { buildingId, isDeleted: false },
            },
          },
        },
      },
    ],
  };
}

export async function denyIfManagerTenantDenied(
  req: Request,
  res: Response,
  tenantId: string | null | undefined,
  /** The caller's transaction, when it is inside one. */
  db: Pick<Prisma.TransactionClient, "tenant"> = prisma,
): Promise<boolean> {
  if (!req.managerScope) return false;
  if (!tenantId) {
    return denyIfManagerBuildingDenied(req, res, null);
  }
  const scoped = managerTenantVisibleWhere(req);
  const visible = await db.tenant.findFirst({
    where: {
      id: tenantId,
      isDeleted: false,
      ...(scoped ?? {}),
    },
    select: { id: true },
  });
  if (!visible) {
    res.status(403).json({
      success: false,
      error: "Tenant is not in your assigned buildings",
      code: "BUILDING_ACCESS_DENIED",
    });
    return true;
  }
  return false;
}

/**
 * SECURITY #26 (the owner's ruling of 6 December 2026): `denyIfManagerTenantDenied` as a ROUTE GUARD,
 * for handlers whose area may not import this module - the shop's POS handlers
 * (src/controller/admin/pos/**; "shop may not read pm", src/architecture/code-area-map.ts). Mounted on
 * the manager mount only (routes/manager/Manager.Routes.ts, a composition root), so an administrator
 * never meets it. The placement is the in-handler one: a tenant that is not a live Tenant of the
 * Company is left to the handler, which answers its own 404 / 400 exactly as before; a tenant that is
 * one, but not in the manager's buildings, gets the siblings' 403.
 */
export function requireManagerTenantVisible(pickTenantId: (req: Request) => unknown) {
  const guard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const scope = req.managerScope;
      const raw = pickTenantId(req);
      if (scope && raw !== undefined && raw !== null && String(raw) !== "") {
        const tenantId = String(raw);
        const exists = await prisma.tenant.findFirst({
          where: { id: tenantId, companyId: scope.companyId, isDeleted: false },
          select: { id: true },
        });
        if (exists && (await denyIfManagerTenantDenied(req, res, tenantId))) return;
      }
    } catch (fault) {
      // It stands in for the in-handler call the shop's handlers cannot make, so it fails as those
      // handlers fail (log, then a readable 500) and writes nothing: no alarm row, because a refused
      // read must not write - the A/B lanes' drift step measures exactly that.
      logger.error("requireManagerTenantVisible: the manager tenant check failed", fault);
      if (!res.headersSent) res.status(500).json({ success: false, error: "Failed to check tenant access" });
      return;
    }
    next();
  };
  return Object.assign(guard, { securityGuard26: true as const });
}

/**
 * SECURITY #150 item 3 (7 Dec 2026): GET /manager/pos/ledger listed every Tenant's Shop Account in the
 * Company. The POS handlers are shop code, which may not import pm (darify-platform's architecture gate),
 * so this ROUTE GUARD on the manager mount works out, once, which Tenants the manager may see - the same
 * rule as every tenant route (`managerTenantVisibleWhere`, so the list agrees with
 * GET /manager/pos/ledger/:tenantId) - and leaves the ids on the request. The handler filters by them,
 * and refuses to answer a manager when they are missing (it never falls back to the whole Company).
 * An administrator never meets it (no manager scope).
 */
export async function requireManagerVisibleTenantIds(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const scope = req.managerScope;
    if (scope) {
      const rows = await prisma.tenant.findMany({
        where: { companyId: scope.companyId, isDeleted: false, ...(managerTenantVisibleWhere(req) ?? {}) },
        select: { id: true },
      });
      req.managerVisibleTenantIds = rows.map((r) => r.id);
    }
  } catch (fault) {
    logger.error("requireManagerVisibleTenantIds: the manager tenant scope failed", fault);
    if (!res.headersSent) res.status(500).json({ success: false, error: "Failed to check tenant access" });
    return;
  }
  next();
}

export function managerReportScope(
  req: Request,
  res: Response,
  companyId: string,
  requestedBuildingId?: string,
): ReportScope | null {
  const ids = req.managerScope?.buildingIds;
  if (!ids) {
    return {
      companyId,
      ...(requestedBuildingId ? { buildingIds: [requestedBuildingId] } : {}),
    };
  }
  if (requestedBuildingId) {
    if (!ids.includes(requestedBuildingId)) {
      denyIfManagerBuildingDenied(req, res, requestedBuildingId);
      return null;
    }
    return { companyId, buildingIds: [requestedBuildingId] };
  }
  return { companyId, buildingIds: ids };
}

export function managerVisibleUsersWhere(
  req: Request,
): Prisma.UserWhereInput | undefined {
  const ids = req.managerScope?.buildingIds;
  if (!ids) return undefined;
  if (!ids.length) return matchesNothing();
  const buildingId = ids.length === 1 ? ids[0] : { in: ids };
  return {
    role: { in: [UserRole.MANAGER, UserRole.PROPERTY_OWNER, UserRole.TENANT] },
    OR: [
      {
        role: UserRole.MANAGER,
        staffAssignments: {
          some: {
            buildingId,
            isDeleted: false,
            isActive: true,
          },
        },
      },
      {
        role: UserRole.TENANT,
        tenantProfiles: {
          some: {
            isDeleted: false,
            // SECURITY #150 item 2: none FIRST - the same MongoDB $lookup-alias rule as
            // managerTenantVisibleWhere above. Do not reorder; pinned by manager-visible-users-arms.mongo.test.ts.
            OR: [
              {
                leaseTenants: {
                  none: { isDeleted: false, lease: { isDeleted: false } },
                },
              },
              {
                leaseTenants: {
                  some: {
                    isDeleted: false,
                    lease: {
                      isDeleted: false,
                      unit: { buildingId, isDeleted: false },
                    },
                  },
                },
              },
            ],
          },
        },
      },
      {
        role: UserRole.PROPERTY_OWNER,
        // SECURITY #150 item 2: none FIRST (MongoDB $lookup alias, as above). Do not reorder.
        OR: [
          {
            ownerships: {
              none: { isDeleted: false },
            },
          },
          {
            ownerships: {
              some: {
                isDeleted: false,
                unit: { buildingId, isDeleted: false },
              },
            },
          },
        ],
      },
    ],
  };
}
