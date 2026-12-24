import { Response } from "express";
import prisma from "@/lib/prisma";
import { companyTimeZone } from "@/platform/company-time-zone";
import type { AuthRequest } from "@/middlewares/auth";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import logger from "@/utils/logger";
import { managerReportScope } from "@/utils/manager-scope";
import {
  communicationReminderEffectivenessQuerySchema,
  communicationSmsFailedQuerySchema,
  communicationSmsReportQuerySchema,
  resolveReportDateRange,
  type CommunicationSmsReportQuery,
} from "@/validation/admin/report/ReportValidation";
import {
  getRentReminderSmsEffectivenessReport,
  getSmsByBuildingReport,
  getSmsDeliveryOverviewReport,
  listFailedSmsReportPage,
  smsExportCsvHeader,
  smsExportCsvLine,
  streamSmsExportRows,
} from "@/services/communication/communication-report.service";
import type { CommunicationSmsFilters } from "@/services/communication/communication-report.service";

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

function filtersFromParsed(
  parsed: CommunicationSmsReportQuery,
  buildingIds: string[] | undefined,
): CommunicationSmsFilters {
  return {
    ...(buildingIds ? { buildingIds } : {}),
    ...(parsed.status ? { status: parsed.status } : {}),
    ...(parsed.batchId ? { batchId: parsed.batchId } : {}),
  };
}

/** GET /api/v1/admin/reports/communication/sms-delivery */
export const adminReportCommunicationSmsDelivery = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = communicationSmsReportQuerySchema.safeParse(req.query);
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

    const range = resolveReportDateRange(parsed.data, 2, await companyTimeZone(prisma, companyId));
    const filters = filtersFromParsed(parsed.data, scope.buildingIds);
    const data = await getSmsDeliveryOverviewReport(companyId, range, filters);

    return res.status(200).json({
      success: true,
      data,
      meta: { range },
    });
  } catch (e) {
    logger.error("adminReportCommunicationSmsDelivery", e);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/** GET /api/v1/admin/reports/communication/sms-failed */
export const adminReportCommunicationSmsFailed = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = communicationSmsFailedQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { buildingId, page, limit, batchId } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;

    const range = resolveReportDateRange(parsed.data, 2, await companyTimeZone(prisma, companyId));
    const filters: CommunicationSmsFilters = {
      ...(scope.buildingIds ? { buildingIds: scope.buildingIds } : {}),
      ...(batchId ? { batchId } : {}),
    };

    const data = await listFailedSmsReportPage({
      companyId,
      range,
      filters,
      page,
      limit,
    });

    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    logger.error("adminReportCommunicationSmsFailed", e);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/** GET /api/v1/admin/reports/communication/sms-by-building */
export const adminReportCommunicationSmsByBuilding = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = communicationSmsReportQuerySchema.safeParse(req.query);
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

    const range = resolveReportDateRange(parsed.data, 2, await companyTimeZone(prisma, companyId));
    const data = await getSmsByBuildingReport(
      companyId,
      range,
      filtersFromParsed(parsed.data, scope.buildingIds),
    );

    return res.status(200).json({ success: true, data, meta: { range } });
  } catch (e) {
    logger.error("adminReportCommunicationSmsByBuilding", e);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/** GET /api/v1/admin/reports/communication/rent-reminder-effectiveness */
export const adminReportCommunicationRentReminderEffectiveness = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = communicationReminderEffectivenessQuerySchema.safeParse(
      req.query,
    );
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid query",
        details: parsed.error.flatten(),
      });
    }

    const { windowDays, buildingId, ...rangeParts } = parsed.data;
    if (buildingId && !(await assertBuildingInCompany(buildingId, companyId))) {
      return res.status(404).json({
        success: false,
        error: "Building not found",
        code: "BUILDING_NOT_FOUND",
      });
    }
    const scope = managerReportScope(req, res, companyId, buildingId);
    if (!scope) return;

    const range = resolveReportDateRange(rangeParts, 11, await companyTimeZone(prisma, companyId));

    const data = await getRentReminderSmsEffectivenessReport({
      companyId,
      range,
      windowDays,
      ...(scope.buildingIds ? { buildingIds: scope.buildingIds } : {}),
    });

    return res.status(200).json({
      success: true,
      data,
      meta: { range, windowDays },
    });
  } catch (e) {
    logger.error("adminReportCommunicationRentReminderEffectiveness", e);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

/** GET /api/v1/admin/reports/communication/sms-export — streaming CSV */
export const adminReportCommunicationSmsExport = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = communicationSmsReportQuerySchema.safeParse(req.query);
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

    const range = resolveReportDateRange(parsed.data, 5, await companyTimeZone(prisma, companyId));
    const filters = filtersFromParsed(parsed.data, scope.buildingIds);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="sms-messages-export.csv"',
    );
    res.write(`${smsExportCsvHeader()}\n`);

    for await (const row of streamSmsExportRows({
      companyId,
      range,
      filters,
    })) {
      res.write(`${smsExportCsvLine(row)}\n`);
    }
    res.end();
    return;
  } catch (e) {
    logger.error("adminReportCommunicationSmsExport", e);
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        message: "Internal server error",
      });
      return;
    }
    res.end();
    return;
  }
};
