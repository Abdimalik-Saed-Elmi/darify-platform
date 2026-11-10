import { Request, Response } from "express";
import { UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  BUILDING_ADDRESS_ID_SELECT,
  rebuildBuildingAddressFields,
} from "@/areas/core/address/building-address-compat";
import { companyBuildingsForPerformanceReport, companyListsForCompaniesReport } from "@/controller/global/company/company-core-lists";

/**
 * Global reporting — aligned with property-management schema
 * (Company, Building, User, Unit, Ownership). Legacy booking/aviation metrics removed.
 */

export const getCompaniesReport = async (req: Request, res: Response) => {
  try {
    const found = await prisma.company.findMany({
      where: { isDeleted: false },
      include: {
        users: {
          where: { isDeleted: false },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    // Core holds no relation to Company (Q4-14): its lists are loaded by companyId.
    const listsOf = await companyListsForCompaniesReport(found.map((c) => c.id), BUILDING_ADDRESS_ID_SELECT);
    const companies = found.map((c) => ({ ...c, ...listsOf(c.id) }));

    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, companies.flatMap((c) => c.buildings));

    const companiesWithMetrics = companies.map((company) => ({
      ...company,
      metrics: {
        userCount: company.users.length,
        buildingCount: company.buildings.length,
        unitCount: company.units.length,
        propertyOwnerCount: company.users.filter(
          (u) => u.role === UserRole.PROPERTY_OWNER
        ).length,
      },
    }));

    const summary = {
      totalCompanies: companies.length,
      activeCompanies: companies.filter((c) => c.isActive).length,
      totalUsers: companiesWithMetrics.reduce((s, c) => s + c.metrics.userCount, 0),
      totalBuildings: companiesWithMetrics.reduce((s, c) => s + c.metrics.buildingCount, 0),
      totalUnits: companiesWithMetrics.reduce((s, c) => s + c.metrics.unitCount, 0),
      totalPropertyOwners: companiesWithMetrics.reduce(
        (s, c) => s + c.metrics.propertyOwnerCount,
        0
      ),
    };

    return res.status(200).json({
      success: true,
      data: {
        companies: companiesWithMetrics,
        summary,
        filters: req.query,
      },
    });
  } catch (error) {
    console.error("Error fetching companies report:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch companies report",
    });
  }
};

export const getFinancialReport = async (_req: Request, res: Response) => {
  return res.status(200).json({
    success: true,
    data: {
      summary: {
        totalRevenue: 0,
        note: "Wire Expense / billing models when financial KPIs are defined.",
      },
    },
  });
};

export const getPerformanceReport = async (req: Request, res: Response) => {
  try {
    const { companyId } = req.query;

    const found = await prisma.company.findMany({
      where: createCompanyWhere(companyId),
      include: {
        users: {
          where: { isDeleted: false },
          select: { id: true, isActive: true },
        },
      },
    });
    const buildingsOf = await companyBuildingsForPerformanceReport(found.map((c) => c.id));
    const companies = found.map((c) => ({ ...c, buildings: buildingsOf(c.id) }));

    const performanceData = companies.map((company) => ({
      company: {
        id: company.id,
        name: company.name,
        businessType: company.businessType,
        isActive: company.isActive,
      },
      metrics: {
        activeUsers: company.users.filter((u) => u.isActive).length,
        activeBuildings: company.buildings.filter((b) => b.isActive).length,
      },
    }));

    return res.status(200).json({
      success: true,
      data: {
        performanceData,
        systemMetrics: {
          totalCompanies: companies.length,
        },
        filters: {
          startDate: req.query.startDate,
          endDate: req.query.endDate,
          companyId: req.query.companyId,
        },
      },
    });
  } catch (error) {
    console.error("Error fetching performance report:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch performance report",
    });
  }
};

function createCompanyWhere(companyId: unknown): { id?: string; isDeleted: boolean } {
  const base = { isDeleted: false as const };
  if (companyId && typeof companyId === "string") {
    return { ...base, id: companyId };
  }
  return base;
}

export const getSystemReport = async (_req: Request, res: Response) => {
  try {
    const [
      totalCompanies,
      totalUsers,
      totalUnits,
      totalOwnerships,
      totalBuildings,
      activeCompanies,
      activeUsers,
    ] = await Promise.all([
      prisma.company.count({ where: { isDeleted: false } }),
      prisma.user.count({ where: { isDeleted: false } }),
      prisma.unit.count({ where: { isDeleted: false } }),
      prisma.ownership.count({ where: { isDeleted: false } }),
      prisma.building.count({ where: { isDeleted: false } }),
      prisma.company.count({ where: { isDeleted: false, isActive: true } }),
      prisma.user.count({ where: { isDeleted: false, isActive: true } }),
    ]);

    const recentCompanies = await prisma.company.findMany({
      where: { isDeleted: false },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        name: true,
        businessType: true,
        createdAt: true,
        isActive: true,
      },
    });

    return res.status(200).json({
      success: true,
      data: {
        statistics: {
          totalCompanies,
          totalUsers,
          totalUnits,
          totalOwnerships,
          totalBuildings,
          activeCompanies,
          activeUsers,
          inactiveCompanies: totalCompanies - activeCompanies,
          inactiveUsers: totalUsers - activeUsers,
        },
        recentActivity: {
          companies: recentCompanies,
        },
        lastUpdated: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("Error fetching system report:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch system report",
    });
  }
};

export const exportReportData = async (req: Request, res: Response) => {
  try {
    const { reportType, format = "json" } = req.query;

    let payload: unknown;

    switch (reportType) {
      case "companies":
        payload = await prisma.company.findMany({
          where: { isDeleted: false },
          select: { id: true, name: true, businessType: true, isActive: true },
        });
        break;
      case "financial":
      case "performance":
      case "system":
        payload = { message: "Use the corresponding report endpoint for structured JSON." };
        break;
      default:
        return res.status(400).json({
          success: false,
          error: "Invalid report type",
        });
    }

    const timestamp = new Date().toISOString().split("T")[0];
    const filename = `${String(reportType)}_report_${timestamp}`;

    if (format === "csv") {
      res.setHeader("Content-Type", "text/csv");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${filename}.csv"`,
      );
      return res.send(JSON.stringify(payload, null, 2));
    }

    res.setHeader("Content-Type", "application/json");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${filename}.json"`,
    );
    return res.json({ success: true, data: payload });
  } catch (error) {
    console.error("Error exporting report data:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to export report data",
    });
  }
};
