import { Response } from "express";
import prisma from "@/lib/prisma";
import { companyTimeZone } from "@/platform/company-time-zone";
import type { AuthRequest } from "@/middlewares/auth";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { denyIfManagerBuildingDenied, denyIfManagerTenantDenied, managerReportScope } from "@/utils/manager-scope";
import {
  dashboardFinancialsQuerySchema,
  reportRangeQuerySchema,
  resolveReportDateRange,
  resolveRentCollectionDateRange,
  resolveAsOfDate,
  stockValuationQuerySchema,
} from "@/validation/admin/report/ReportValidation";
import { getDashboardFinancials } from "@/services/report/dashboard-financials.service";
import { getMonthlyIncome } from "@/services/report/monthly-income.service";
import { getOverdueSchedules } from "@/services/report/overdue.service";
import { getOutstandingByLeaseAndBuilding } from "@/services/report/outstanding.service";
import {
  getOccupancySnapshot,
  getOccupancyTrend,
} from "@/services/report/occupancy.service";
import { getLeaseAnalytics } from "@/services/report/lease-analytics.service";
import { getExpenseAnalysis } from "@/services/report/expense-analysis.service";
import { getBuildingPerformance } from "@/services/report/building-performance.service";
import { getMaintenanceSummary } from "@/services/report/maintenance-summary.service";
import { getRentCollectionReport } from "@/services/report/rent-collection-report.service";
import { getExpensesReport } from "@/services/report/expenses-report.service";
import { getOccupancyVacancyReport } from "@/services/report/occupancy-vacancy.service";
import { getMaintenanceCostsReport } from "@/services/report/maintenance-costs.service";
import { getTenantHistoryReport } from "@/services/report/tenant-history.service";
import { getTenantStatementReport } from "@/services/report/tenant-statement.service";
import { getAccountStatementReport } from "@/services/report/account-statement.service";
import { getStockValuationReport } from "@/services/report/stock-valuation.service";
import type { StockItemKind } from "@prisma/client";
import { getUtilityProfitReport } from "@/services/report/utility-profit.service";
import { businessMonthDateRange, currentBusinessMonthKey } from "@/utils/business-timezone";

async function assertBuildingInCompany(
  buildingId: string,
  companyId: string,
): Promise<boolean> {
  const b = await prisma.building.findFirst({
    where: { id: buildingId, companyId, isDeleted: false },
    select: { id: true },
  });
  return !!b;
}

async function assertTenantInCompany(
  tenantId: string,
  companyId: string,
): Promise<boolean> {
  const t = await prisma.tenant.findFirst({
    where: { id: tenantId, companyId, isDeleted: false },
    select: { id: true },
  });
  return !!t;
}

async function assertAccountInCompany(
  accountId: string,
  companyId: string,
): Promise<boolean> {
  const a = await prisma.account.findFirst({
    where: { id: accountId, companyId, isDeleted: false },
    select: { id: true },
  });
  return !!a;
}

/** GET /api/v1/admin/reports/dashboard-financials */
export const adminReportDashboardFinancials = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = dashboardFinancialsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;

    const hasLegacyRange = Boolean(
      parsed.data.from ||
        parsed.data.to ||
        parsed.data.startDate ||
        parsed.data.endDate ||
        parsed.data.dateFrom ||
        parsed.data.dateTo,
    );

    let periodRange: ReturnType<typeof resolveReportDateRange> | undefined;
    if (parsed.data.periodMode) {
      const resolved = resolveRentCollectionDateRange(parsed.data, await companyTimeZone(prisma, companyId));
      periodRange = resolved.allTime ? undefined : resolved.range;
    } else if (hasLegacyRange) {
      periodRange = resolveReportDateRange(parsed.data, 0, await companyTimeZone(prisma, companyId));
    }

    const data = await getDashboardFinancials(scope, periodRange);
    return res.status(200).json({ success: true, data });
  } catch (e) {
    console.error("adminReportDashboardFinancials", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/maintenance-summary */
export const adminReportMaintenanceSummary = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, ...rest } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const range = resolveReportDateRange(rest, 11, await companyTimeZone(prisma, companyId));
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const data = await getMaintenanceSummary(scope, range);
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("adminReportMaintenanceSummary", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/rent-collection */
export const adminReportRentCollection = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, status, ...rest } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const { range, allTime } = resolveRentCollectionDateRange(rest, await companyTimeZone(prisma, companyId));
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const data = await getRentCollectionReport(scope, range, {
      allTime,
      status,
    });
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("adminReportRentCollection", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/monthly-income */
export const adminReportMonthlyIncome = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, ...rest } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const range = resolveReportDateRange(rest, 11, await companyTimeZone(prisma, companyId));
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const data = await getMonthlyIncome(scope, range);
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("adminReportMonthlyIncome", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/overdue */
export const adminReportOverdue = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, ...rest } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const range = resolveReportDateRange(rest, 0, await companyTimeZone(prisma, companyId));
    const asOf = range.to;
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const data = await getOverdueSchedules(scope, asOf);
    return res.status(200).json({ success: true, data, meta: { asOf } });
  } catch (e) {
    console.error("adminReportOverdue", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/outstanding */
export const adminReportOutstanding = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const data = await getOutstandingByLeaseAndBuilding(scope);
    return res.status(200).json({ success: true, data });
  } catch (e) {
    console.error("adminReportOutstanding", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/occupancy */
export const adminReportOccupancy = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, ...rest } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const range = resolveReportDateRange(rest, 11, await companyTimeZone(prisma, companyId));
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const [snapshot, trend] = await Promise.all([
      getOccupancySnapshot(scope),
      getOccupancyTrend(scope, range),
    ]);
    return res
      .status(200)
      .json({ success: true, data: { snapshot, trend }, meta: { range } });
  } catch (e) {
    console.error("adminReportOccupancy", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/lease-analytics */
export const adminReportLeaseAnalytics = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, ...rest } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const range = resolveReportDateRange(rest, 11, await companyTimeZone(prisma, companyId));
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const data = await getLeaseAnalytics(scope, range);
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("adminReportLeaseAnalytics", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/expense-analysis */
export const adminReportExpenseAnalysis = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, ...rest } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const range = resolveReportDateRange(rest, 11, await companyTimeZone(prisma, companyId));
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const data = await getExpenseAnalysis(scope, range);
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("adminReportExpenseAnalysis", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/expenses */
export const adminReportExpenses = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, categoryId, ...rest } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const range = resolveReportDateRange(rest, 5, await companyTimeZone(prisma, companyId));
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const data = await getExpensesReport(scope, range, categoryId);
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("adminReportExpenses", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/occupancy-vacancy */
export const adminReportOccupancyVacancy = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const data = await getOccupancyVacancyReport(scope);
    return res.status(200).json({ success: true, data });
  } catch (e) {
    console.error("adminReportOccupancyVacancy", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/maintenance-costs */
export const adminReportMaintenanceCosts = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, ...rest } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const range = resolveReportDateRange(rest, 11, await companyTimeZone(prisma, companyId));
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const data = await getMaintenanceCostsReport(scope, range);
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("adminReportMaintenanceCosts", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/tenant-history */
export const adminReportTenantHistory = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, tenantId, ...rest } = parsed.data;
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        error: "tenantId is required",
      });
    }
    if (!(await assertTenantInCompany(tenantId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Tenant not found",
        code: "TENANT_NOT_FOUND",
      });
    }
    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const range = resolveReportDateRange(rest, 11, await companyTimeZone(prisma, companyId));
    if (buildingId && denyIfManagerBuildingDenied(req, res, buildingId)) return;
    const data = await getTenantHistoryReport(
      companyId,
      tenantId,
      range,
      buildingId,
      req.managerScope && (buildingId ? [buildingId] : req.managerScope.buildingIds),
    );
    if (!data) {
      return res.status(404).json({ success: false, error: "Tenant not found" });
    }
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("adminReportTenantHistory", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/tenant-statement */
export const adminReportTenantStatement = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, tenantId, ...rest } = parsed.data;
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        error: "tenantId is required",
      });
    }
    if (!(await assertTenantInCompany(tenantId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Tenant not found",
        code: "TENANT_NOT_FOUND",
      });
    }
    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;

    const range = resolveReportDateRange(rest, 5, await companyTimeZone(prisma, companyId));
    if (buildingId && denyIfManagerBuildingDenied(req, res, buildingId)) return;
    const data = await getTenantStatementReport(companyId, tenantId, range, req.managerScope?.buildingIds);
    if (!data) {
      return res.status(404).json({ success: false, error: "Tenant not found" });
    }
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("adminReportTenantStatement", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/account-statement */
export const adminReportAccountStatement = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { accountId, ...rest } = parsed.data;
    if (!accountId) {
      return res.status(400).json({
        success: false,
        error: "accountId is required",
      });
    }
    if (!(await assertAccountInCompany(accountId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Cash & Bank Account not found",
        code: "ACCOUNT_NOT_FOUND",
      });
    }

    const range = resolveReportDateRange(rest, 5, await companyTimeZone(prisma, companyId));
    const data = await getAccountStatementReport(companyId, accountId, range);
    if (!data) {
      return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
    }
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("adminReportAccountStatement", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/building-performance */
export const adminReportBuildingPerformance = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = reportRangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, ...rest } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }

    const range = resolveReportDateRange(rest, 11, await companyTimeZone(prisma, companyId));
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const data = await getBuildingPerformance(scope, range);
    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    console.error("adminReportBuildingPerformance", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** GET /api/v1/admin/reports/stock-valuation?asOf=YYYY-MM-DD&kind=SUPPLY|SHOP_PRODUCT|ALL */
export const adminReportStockValuation = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = stockValuationQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }
    const asOf = resolveAsOfDate(parsed.data.asOf, await companyTimeZone(prisma, companyId));
    const kinds: StockItemKind[] =
      parsed.data.kind === "ALL" ? ["SUPPLY", "SHOP_PRODUCT"] : [parsed.data.kind];
    const data = await getStockValuationReport({ companyId, asOf, kinds });
    return res.status(200).json({ success: true, data, meta: { asOf, kinds } });
  } catch (e) {
    console.error("adminReportStockValuation", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * GET /api/v1/admin/reports/utility-profit?fromMonth=YYYY-MM&toMonth=YYYY-MM&buildingId=&utilityType=
 * In-house utilities: bought vs billed to Tenants, lost, cost, income and profit
 * per Building, month and utility. Defaults to the last 6 months.
 */
export const adminReportUtilityProfit = async (req: AuthRequest, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const MONTH = /^(\d{4})-(\d{2})$/;
    const q = (k: string) => (typeof req.query[k] === "string" ? (req.query[k] as string).trim() : "");
    const tz = await companyTimeZone(prisma, companyId);
    const nowKey = currentBusinessMonthKey(new Date(), tz);
    const [ny, nm] = nowKey.split("-").map(Number);
    const sixBack = new Date(Date.UTC(ny, nm - 1 - 5, 1));
    const defaultFrom = `${sixBack.getUTCFullYear()}-${String(sixBack.getUTCMonth() + 1).padStart(2, "0")}`;
    const fromKey = MONTH.test(q("fromMonth")) ? q("fromMonth") : defaultFrom;
    const toKey = MONTH.test(q("toMonth")) ? q("toMonth") : nowKey;
    if (fromKey > toKey) {
      return res.status(400).json({ success: false, error: "The start month must be before the end month" });
    }
    const [fy, fm] = fromKey.split("-").map(Number);
    const [ty, tm] = toKey.split("-").map(Number);
    const buildingId = q("buildingId") || undefined;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({ success: false, error: "Building not found" });
    }
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;
    const type = q("utilityType").toUpperCase();
    const utilityType = type === "ELECTRICITY" || type === "WATER" || type === "WASTE" ? type : undefined;
    const data = await getUtilityProfitReport({
      ...scope,
      from: businessMonthDateRange(fy, fm, tz).from,
      to: businessMonthDateRange(ty, tm, tz).to,
      utilityType,
    });
    return res.status(200).json({ success: true, data });
  } catch (e) {
    console.error("adminReportUtilityProfit", e);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
