import { Request as ExpressRequest, Response } from "express";
import { UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  getCompaniesFinancials,
  getPlatformSummary,
} from "@/services/report/platform-report.service";
import { getSaasDashboardStats } from "@/services/platform-payment.service";

interface User {
  id: string;
  companyId?: string;
  buildingIds?: string[];
  role?: string;
}

interface Request extends ExpressRequest {
  user?: User;
}

/** GLOBAL_ADMIN dashboard — companies, buildings, users, units, rent KPIs, rankings. */
export const getGlobalDashboardOverview = async (req: Request, res: Response) => {
  try {
    const now = new Date();
    const ytdFrom = new Date(Date.UTC(now.getUTCFullYear(), 0, 1, 0, 0, 0, 0));

    const mtdStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0),
    );

    const [
      totalCompanies,
      activeCompanies,
      inactiveCompanies,
      totalBranches,
      totalUsers,
      totalUnits,
      propertyOwners,
      platform,
      companiesFinancials,
      topPropertyOwnerRows,
      smsTotalMtd,
      smsByCompanyGroups,
      saasBilling,
    ] = await Promise.all([
      prisma.company.count({ where: { isDeleted: false } }),
      prisma.company.count({
        where: { isActive: true, isDeleted: false },
      }),
      prisma.company.count({
        where: { isActive: false, isDeleted: false },
      }),
      prisma.building.count({ where: { isDeleted: false } }),
      prisma.user.count({ where: { isDeleted: false } }),
      prisma.unit.count({ where: { isDeleted: false } }),
      prisma.user.count({
        where: { isDeleted: false, role: UserRole.PROPERTY_OWNER },
      }),
      getPlatformSummary(),
      getCompaniesFinancials({ from: ytdFrom, to: now }),
      prisma.user.findMany({
        where: { isDeleted: false, role: UserRole.PROPERTY_OWNER },
        take: 8,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          email: true,
          _count: {
            select: {
              ownerships: {
                where: { isDeleted: false, isActive: true },
              },
            },
          },
        },
      }),
      prisma.smsMessage.count({
        where: { createdAt: { gte: mtdStart, lte: now } },
      }),
      prisma.smsMessage.groupBy({
        by: ["companyId"],
        where: { createdAt: { gte: mtdStart, lte: now } },
        _count: { _all: true },
      }),
      getSaasDashboardStats(),
    ]);

    const topCompanies = companiesFinancials.slice(0, 12).map((c) => ({
      companyId: c.companyId,
      name: c.companyName,
      rentCollected: c.rentCollected,
      noi: c.noi,
      occupancyRate: c.occupancyRate,
      activeLeases: c.activeLeases,
    }));

    const topPropertyOwners = topPropertyOwnerRows.map((u) => ({
      userId: u.id,
      name: u.name ?? "",
      email: u.email,
      unitsOwned: u._count.ownerships,
    }));

    const smsSorted = [...smsByCompanyGroups].sort(
      (a, b) => b._count._all - a._count._all,
    );
    const topSmsSlice = smsSorted.slice(0, 12);
    const smsCompanyIds = topSmsSlice.map((r) => r.companyId);
    const smsCompanyRows = smsCompanyIds.length
      ? await prisma.company.findMany({
          where: { id: { in: smsCompanyIds }, isDeleted: false },
          select: { id: true, name: true },
        })
      : [];
    const smsCompanyNameById = new Map(
      smsCompanyRows.map((c) => [c.id, c.name]),
    );
    const smsTopCompanies = topSmsSlice.map((r) => ({
      companyId: r.companyId,
      name: smsCompanyNameById.get(r.companyId) ?? r.companyId,
      smsCount: r._count._all,
    }));

    const dashboardData = {
      companies: {
        total: totalCompanies,
        active: activeCompanies,
        inactive: inactiveCompanies,
      },
      buildings: totalBranches,
      users: totalUsers,
      totalUnits,
      propertyOwners,
      propertyFinancials: {
        rentCollectedMTD: platform.rentCollectedMTD,
        outstandingTotal: platform.outstandingTotal,
        expensesMTD: platform.expensesMTD,
        activeLeases: platform.activeLeases,
        occupiedUnits: platform.occupiedUnits,
        occupancyRate: platform.occupancyRate,
        monthlyRevenue: platform.monthlySeries,
      },
      topCompanies,
      topPropertyOwners,
      sms: {
        totalMonthToDate: smsTotalMtd,
        topCompanies: smsTopCompanies,
      },
      saasBilling,
    };

    return res.status(200).json({
      success: true,
      data: dashboardData,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Error fetching global dashboard overview:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: process.env.NODE_ENV === "development" ? error : undefined,
    });
  }
};
