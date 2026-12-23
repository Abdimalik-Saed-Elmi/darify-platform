import { Response } from "express";
import { FinancialPaymentStatus, LeaseStatus, RentScheduleStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  BUILDING_ADDRESS_ID_SELECT,
  rebuildBuildingAddressFields,
} from "@/business/core/address/building-address-compat";
import { withCoveringInvoices } from "@/services/rent-schedule.service";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
async function tenantProfileForUser(
  userId: string,
  companyId: string | undefined,
) {
  if (!companyId) return null;
  return prisma.tenant.findFirst({
    where: { userId, companyId, isDeleted: false },
    select: {
      id: true,
      displayName: true,
      contactEmail: true,
      contactPhone: true,
      companyId: true,
      isActive: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
        },
      },
    },
  });
}

async function assertLeaseAccessForTenant(
  leaseId: string,
  tenantId: string,
  companyId: string,
) {
  const row = await prisma.leaseTenant.findFirst({
    where: {
      tenantId,
      leaseId,
      isDeleted: false,
      isActive: true,
      lease: { companyId, isDeleted: false },
    },
    select: { id: true },
  });
  return !!row;
}

/** GET /api/v1/tenant/dashboard */
export const getTenantDashboard = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const companyId = req.user!.companyId;
    const tenant = await tenantProfileForUser(userId, companyId);
    if (!tenant) {
      return res.status(200).json({
        success: true,
        data: {
          hasProfile: false,
          tenant: null,
          leasesActive: 0,
          upcomingDue: [] as unknown[],
          recentPayments: [] as unknown[],
        },
      });
    }

    const leasesWhere = {
      companyId: tenant.companyId,
      isDeleted: false,
      tenants: {
        some: {
          tenantId: tenant.id,
          isDeleted: false,
          isActive: true,
        },
      },
    };

    const [leasesActive, leases] = await Promise.all([
      prisma.lease.count({
        where: { ...leasesWhere, status: LeaseStatus.ACTIVE },
      }),
      prisma.lease.findMany({
        where: leasesWhere,
        take: 5,
        orderBy: { startDate: "desc" },
        select: {
          id: true,
          status: true,
          contractNumber: true,
          rentAmount: true,
          startDate: true,
          endDate: true,
          unit: {
            select: {
              unitNumber: true,
              building: { select: { id: true, name: true } },
            },
          },
        },
      }),
    ]);

    const leaseIds = leases.map((l) => l.id);
    const upcomingDue =
      leaseIds.length === 0
        ? []
        : await prisma.rentSchedule.findMany({
            where: {
              companyId: tenant.companyId,
              leaseId: { in: leaseIds },
              isDeleted: false,
              status: {
                in: [
                  RentScheduleStatus.PENDING,
                  RentScheduleStatus.PARTIALLY_PAID,
                  RentScheduleStatus.OVERDUE,
                ],
              },
              dueDate: { gte: new Date() },
            },
            orderBy: { dueDate: "asc" },
            take: 5,
            select: {
              id: true,
              dueDate: true,
              expectedAmount: true,
              paidAmount: true,
              leaseId: true,
            },
          });

    const recentPayments =
      leaseIds.length === 0
        ? []
        : await prisma.financialPayment
            .findMany({
              where: {
                companyId: tenant.companyId,
                leaseId: { in: leaseIds },
                isDeleted: false,
                status: { not: FinancialPaymentStatus.REFUNDED },
              },
              orderBy: { paidAt: "desc" },
              take: 8,
              select: {
                id: true,
                amount: true,
                paidAt: true,
                leaseId: true,
                receiptNumber: true,
                paymentMethod: { select: { name: true } },
              },
            })
            .then((rows) =>
              rows.map(({ paymentMethod, ...p }) => ({
                ...p,
                method: paymentMethod?.name ?? null,
              })),
            );

    return res.status(200).json({
      success: true,
      data: {
        hasProfile: true,
        tenant,
        leasesActive,
        leases,
        upcomingDue,
        recentPayments,
      },
    });
  } catch (error) {
    logger.error("getTenantDashboard", error);
    return res.status(500).json({ success: false, error: "Failed to load dashboard" });
  }
};

/** GET /api/v1/tenant/leases */
export const listTenantLeases = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const companyId = req.user!.companyId;
    const tenant = await tenantProfileForUser(userId, companyId);
    if (!tenant) {
      return res.status(200).json({ success: true, data: [] });
    }

    const rows = await prisma.lease.findMany({
      where: {
        companyId: tenant.companyId,
        isDeleted: false,
        tenants: {
          some: {
            tenantId: tenant.id,
            isDeleted: false,
            isActive: true,
          },
        },
      },
      orderBy: { startDate: "desc" },
      include: {
        unit: {
          select: {
            unitNumber: true,
            building: { select: { id: true, name: true } },
          },
        },
      },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("listTenantLeases", error);
    return res.status(500).json({ success: false, error: "Failed to list leases" });
  }
};

/** GET /api/v1/tenant/leases/:leaseId */
export const getTenantLease = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const companyId = req.user!.companyId;
    const tenant = await tenantProfileForUser(userId, companyId);
    const leaseId = req.params.leaseId;
    if (!tenant || !leaseId) {
      return res.status(404).json({ success: false, error: "Not found" });
    }

    const ok = await assertLeaseAccessForTenant(leaseId, tenant.id, tenant.companyId);
    if (!ok) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }

    const lease = await prisma.lease.findFirst({
      where: { id: leaseId, companyId: tenant.companyId, isDeleted: false },
      include: {
        unit: {
          select: {
            unitNumber: true,
            floorNumber: true,
            building: { select: { id: true, name: true, address: true, ...BUILDING_ADDRESS_ID_SELECT } },
          },
        },
      },
    });

    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, [lease?.unit?.building]);

    return res.status(200).json({ success: true, data: lease });
  } catch (error) {
    logger.error("getTenantLease", error);
    return res.status(500).json({ success: false, error: "Failed to load lease" });
  }
};

/** GET /api/v1/tenant/leases/:leaseId/schedules */
export const listTenantLeaseSchedules = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const userId = req.user!.id;
    const companyId = req.user!.companyId;
    const tenant = await tenantProfileForUser(userId, companyId);
    const leaseId = req.params.leaseId;
    if (!tenant || !leaseId) {
      return res.status(404).json({ success: false, error: "Not found" });
    }

    const ok = await assertLeaseAccessForTenant(leaseId, tenant.id, tenant.companyId);
    if (!ok) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }

    const rows = await prisma.rentSchedule.findMany({
      where: {
        leaseId,
        companyId: tenant.companyId,
        isDeleted: false,
      },
      orderBy: { dueDate: "asc" },
    });
    const data = await withCoveringInvoices(tenant.companyId, leaseId, rows);

    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("listTenantLeaseSchedules", error);
    return res.status(500).json({ success: false, error: "Failed to load schedules" });
  }
};

/** GET /api/v1/tenant/leases/:leaseId/payments */
export const listTenantLeasePayments = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const userId = req.user!.id;
    const companyId = req.user!.companyId;
    const tenant = await tenantProfileForUser(userId, companyId);
    const leaseId = req.params.leaseId;
    if (!tenant || !leaseId) {
      return res.status(404).json({ success: false, error: "Not found" });
    }

    const ok = await assertLeaseAccessForTenant(leaseId, tenant.id, tenant.companyId);
    if (!ok) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }

    const rows = await prisma.financialPayment.findMany({
      where: {
        leaseId,
        companyId: tenant.companyId,
        isDeleted: false,
      },
      orderBy: { paidAt: "desc" },
      include: {
        paymentMethod: { select: { name: true } },
        invoice: { select: { id: true, invoiceNumber: true } },
      },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("listTenantLeasePayments", error);
    return res.status(500).json({ success: false, error: "Failed to load payments" });
  }
};

/** GET /api/v1/tenant/maintenance-requests */
export const listTenantMaintenanceRequests = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const userId = req.user!.id;
    const companyId = req.user!.companyId;
    const tenant = await tenantProfileForUser(userId, companyId);
    if (!tenant) {
      return res.status(200).json({ success: true, data: [] });
    }

    const rows = await prisma.maintenanceRequest.findMany({
      where: {
        companyId: tenant.companyId,
        isDeleted: false,
        reportedById: userId,
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        createdAt: true,
        building: { select: { name: true } },
        unit: { select: { unitNumber: true } },
      },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("listTenantMaintenanceRequests", error);
    return res.status(500).json({
      success: false,
      error: "Failed to load maintenance",
    });
  }
};

const tenantUtilityBillSelect = {
  id: true,
  billNumber: true,
  issueDate: true,
  dueDate: true,
  previousReading: true,
  currentReading: true,
  unitsUsed: true,
  ratePerUnit: true,
  unitLabel: true,
  usageCost: true,
  previousBalance: true,
  totalAmount: true,
  status: true,
  sentAt: true,
  paidAt: true,
  paidAmount: true,
  paidMethod: true,
  paidReference: true,
  utilityCompany: {
    select: { id: true, name: true, type: true, paymentInstructions: true },
  },
  utilityCustomer: {
    select: { houseNo: true, customerName: true, area: true },
  },
  unit: {
    select: {
      unitNumber: true,
      floorNumber: true,
      building: { select: { name: true } },
    },
  },
} as const;

/** GET /api/v1/tenant/utility-bills */
export const listTenantUtilityBills = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const companyId = req.user!.companyId;
    const tenant = await tenantProfileForUser(userId, companyId);
    if (!tenant) {
      return res.status(200).json({ success: true, data: [] });
    }

    const bills = await prisma.utilityBill.findMany({
      where: {
        tenantId: tenant.id,
        status: { in: ["SENT", "PAID"] },
      },
      orderBy: { issueDate: "desc" },
      select: tenantUtilityBillSelect,
    });

    return res.status(200).json({ success: true, data: bills });
  } catch (error) {
    logger.error("listTenantUtilityBills", error);
    return res.status(500).json({
      success: false,
      error: "Failed to load service bills",
    });
  }
};

/** GET /api/v1/tenant/utility-bills/:billId */
export const getTenantUtilityBill = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const companyId = req.user!.companyId;
    const tenant = await tenantProfileForUser(userId, companyId);
    if (!tenant) {
      return res.status(404).json({ success: false, error: "Tenant profile not found" });
    }

    const bill = await prisma.utilityBill.findFirst({
      where: {
        id: req.params.billId,
        tenantId: tenant.id,
        status: { in: ["SENT", "PAID"] },
      },
      select: tenantUtilityBillSelect,
    });

    if (!bill) {
      return res.status(404).json({ success: false, error: "Bill not found" });
    }

    return res.status(200).json({ success: true, data: bill });
  } catch (error) {
    logger.error("getTenantUtilityBill", error);
    return res.status(500).json({
      success: false,
      error: "Failed to load service bill",
    });
  }
};
