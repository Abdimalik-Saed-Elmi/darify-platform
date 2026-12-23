import { syncLeaseHistoryForLease } from "@/business/pm/lease-history";
import { Request as ExpressRequest, Response } from "express";
import { LeaseTenantRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import { withAddedCompanyId } from "@/lib/added-company-id";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { assertLeaseInCompany, withLeasePartiesChange } from "@/services/lease.service";
// ----- brief 15 C (ledger review F1) -----
import { ReservationRuleError } from "@/business/pm/reservation/reservation-rules";
import { isRetryableWriteConflict } from "@/services/financial/cash-and-bank-rules";

/** A change of parties refused by a Reservation's hold (400), or raced on the Unit (409); else null. */
function partiesChangeRefusal(res: Response, error: unknown) {
  if (error instanceof ReservationRuleError) return res.status(400).json({ success: false, error: error.message });
  if (isRetryableWriteConflict(error)) {
    return res.status(409).json({ success: false, error: "The unit was changed by someone else at the same moment; reload it and try again" });
  }
  return null;
}
// ----- end brief 15 C -----
import { assertTenantInCompany } from "@/utils/tenant-access";
import { denyIfManagerBuildingDenied, denyIfManagerTenantDenied } from "@/utils/manager-scope";
import {
  leaseTenantCreateSchema,
  leaseTenantUpdateSchema,
} from "@/validation/admin/lease/LeaseTenantValidation";
import { tenantWithUserSelect } from "@/utils/tenant-payload";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

/** GET /leases/:leaseId/lease-tenants */
export const listLeaseTenantsForLease = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const lease = await assertLeaseInCompany(leaseId, companyId);
    if (!lease) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
    if (denyIfManagerBuildingDenied(req, res, lease.unit?.buildingId)) return;

    const rows = await prisma.leaseTenant.findMany({
      where: { leaseId, isDeleted: false },
      include: {
        tenant: {
          select: tenantWithUserSelect,
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing lease tenants:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list lease tenants",
    });
  }
};

/** POST /leases/:leaseId/lease-tenants */
export const addLeaseTenant = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const parsed = leaseTenantCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const lease = await assertLeaseInCompany(leaseId, companyId);
    if (!lease) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
    if (denyIfManagerBuildingDenied(req, res, lease.unit?.buildingId)) return;

    const body = parsed.data;
    const role = body.role ?? LeaseTenantRole.CO_TENANT;

    const tenant = await assertTenantInCompany(body.tenantId, companyId);
    if (!tenant) {
      return res.status(400).json({
        success: false,
        error: "Tenant not found in your company",
      });
    }
    // SECURITY #26 (review round): nor put a tenant from outside his buildings onto his lease - that
    // tenant would then pass every tenant check through this lease.
    if (await denyIfManagerTenantDenied(req, res, body.tenantId)) return;

    const dup = await prisma.leaseTenant.findFirst({
      where: { leaseId, tenantId: body.tenantId, isDeleted: false },
    });
    if (dup) {
      return res.status(400).json({
        success: false,
        error: "Tenant is already on this lease",
      });
    }

    if (role === LeaseTenantRole.PRIMARY) {
      const existingPrimary = await prisma.leaseTenant.findFirst({
        where: {
          leaseId,
          isDeleted: false,
          role: LeaseTenantRole.PRIMARY,
        },
      });
      if (existingPrimary) {
        return res.status(400).json({
          success: false,
          error: "Lease already has a PRIMARY tenant",
        });
      }
    }

    // brief 15 C (ledger review F1): the parties change writes the Unit's guard and meets the hold.
    const created = await withLeasePartiesChange({ companyId, leaseId }, (db) =>
      db.leaseTenant.create({
        data: withAddedCompanyId(
          {
            leaseId,
            tenantId: body.tenantId,
            role,
            startDate: body.startDate ?? undefined,
            endDate: body.endDate ?? undefined,
          },
          companyId,
        ),
        include: {
          tenant: {
            select: tenantWithUserSelect,
          },
        },
      }),
    );
    // Phase 0 step 7: the lease's tenants are part of its Unit History period (ADR-012).
    await syncLeaseHistoryForLease(prisma, leaseId);

    await createAuditLog({
      action: "CREATE",
      entityType: "LEASE_TENANT",
      entityId: created.id,
      newData: created,
      companyId,
      metadata: { module: "admin-lease-tenants", leaseId },
    });

    return res.status(201).json({
      success: true,
      data: created,
      message: "Lease tenant added",
    });
  } catch (error) {
    const refused = partiesChangeRefusal(res, error); // brief 15 C
    if (refused) return refused;
    logger.error("Error adding lease tenant:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to add lease tenant",
    });
  }
};

/** SECURITY #26 (review round): the building check for a route keyed by a LeaseTenant id. */
async function denyIfManagerLeaseDenied(req: Request, res: Response, leaseId: string): Promise<boolean> {
  if (!req.managerScope) return false;
  const lease = await prisma.lease.findFirst({ where: { id: leaseId }, select: { unit: { select: { buildingId: true } } } });
  return denyIfManagerBuildingDenied(req, res, lease?.unit?.buildingId);
}

async function loadLeaseTenantForCompany(
  leaseTenantId: string,
  companyId: string,
) {
  return prisma.leaseTenant.findFirst({
    where: {
      id: leaseTenantId,
      isDeleted: false,
      lease: { companyId, isDeleted: false },
    },
    include: { lease: { select: { id: true, companyId: true } } },
  });
}

/** PUT /lease-tenants/:leaseTenantId */
export const updateLeaseTenant = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseTenantId } = req.params;
    if (!leaseTenantId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const parsed = leaseTenantUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await loadLeaseTenantForCompany(leaseTenantId, companyId);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Lease tenant not found",
      });
    }
    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
    if (await denyIfManagerLeaseDenied(req, res, existing.leaseId)) return;

    const body = parsed.data;

    if (body.role === LeaseTenantRole.PRIMARY) {
      const other = await prisma.leaseTenant.findFirst({
        where: {
          leaseId: existing.leaseId,
          isDeleted: false,
          role: LeaseTenantRole.PRIMARY,
          id: { not: leaseTenantId },
        },
      });
      if (other) {
        return res.status(400).json({
          success: false,
          error: "Another PRIMARY tenant already exists on this lease",
        });
      }
    }

    // brief 15 C (ledger review F1): the parties change writes the Unit's guard and meets the hold.
    const updated = await withLeasePartiesChange({ companyId, leaseId: existing.leaseId }, (db) =>
      db.leaseTenant.update({
        where: { id: leaseTenantId },
        data: {
          ...(body.role !== undefined && { role: body.role }),
          ...(body.startDate !== undefined && { startDate: body.startDate }),
          ...(body.endDate !== undefined && { endDate: body.endDate }),
          ...(body.isActive !== undefined && { isActive: body.isActive }),
        },
        include: {
          tenant: {
            select: tenantWithUserSelect,
          },
        },
      }),
    );

    await createAuditLog({
      action: "UPDATE",
      entityType: "LEASE_TENANT",
      entityId: leaseTenantId,
      oldData: existing,
      newData: updated,
      companyId,
      metadata: { module: "admin-lease-tenants" },
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Lease tenant updated",
    });
  } catch (error) {
    const refused = partiesChangeRefusal(res, error); // brief 15 C
    if (refused) return refused;
    logger.error("Error updating lease tenant:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update lease tenant",
    });
  }
};

/** DELETE /lease-tenants/:leaseTenantId */
export const deleteLeaseTenant = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseTenantId } = req.params;
    if (!leaseTenantId) {
      return res.status(400).json({ success: false, error: "ID required" });
    }

    const existing = await loadLeaseTenantForCompany(leaseTenantId, companyId);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: "Lease tenant not found",
      });
    }
    // SECURITY #26 (review round, 6 Dec 2026): a manager may not touch a lease outside his buildings.
    if (await denyIfManagerLeaseDenied(req, res, existing.leaseId)) return;

    if (existing.role === LeaseTenantRole.PRIMARY) {
      return res.status(400).json({
        success: false,
        error: "Cannot remove the PRIMARY tenant from the lease",
      });
    }

    // brief 15 C (ledger review F1): removing a party writes the Unit's guard and meets the hold.
    await withLeasePartiesChange({ companyId, leaseId: existing.leaseId }, (db) =>
      db.leaseTenant.update({
        where: { id: leaseTenantId },
        data: { isDeleted: true, isActive: false },
      }),
    );
    // Phase 0 step 7: the lease's tenants are part of its Unit History period (ADR-012).
    await syncLeaseHistoryForLease(prisma, existing.leaseId);

    await createAuditLog({
      action: "DELETE",
      entityType: "LEASE_TENANT",
      entityId: leaseTenantId,
      oldData: existing,
      companyId,
      metadata: { module: "admin-lease-tenants" },
    });

    return res.status(200).json({
      success: true,
      message: "Lease tenant removed",
    });
  } catch (error) {
    const refused = partiesChangeRefusal(res, error); // brief 15 C
    if (refused) return refused;
    logger.error("Error deleting lease tenant:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete lease tenant",
    });
  }
};
