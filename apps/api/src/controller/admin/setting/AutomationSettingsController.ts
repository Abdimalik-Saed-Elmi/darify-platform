import { Request, Response } from 'express';
import prisma from '@/lib/prisma';
import { resolveCompanyTimeZone } from '@/utils/business-timezone';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import { normalizeInvoiceDueDay } from '@/services/financial/invoice-dates';

const getCompanyIdOrRespond = (req: Request, res: Response): string | null => {
  const companyId = (req as any).user?.companyId;
  if (!companyId) {
    res.status(400).json({ success: false, error: 'Company ID required' });
    return null;
  }
  return companyId;
};

function serializeAutomationSettings(
  settings: Awaited<ReturnType<typeof getOrCreateCompanySettings>>,
  timezone: string,
) {
  return {
    automationEnabled: settings.automationEnabled,
    rentReminderDays: settings.rentReminderDays,
    leaseExpiryReminderDays: settings.leaseExpiryReminderDays,
    maintenanceIdleHours: settings.maintenanceIdleHours,
    emailChannelEnabled: settings.emailChannelEnabled,
    smsChannelEnabled: settings.smsChannelEnabled,
    autoInvoiceEnabled: settings.autoInvoiceEnabled,
    autoInvoiceDayOfMonth: settings.autoInvoiceDayOfMonth,
    autoInvoiceHour: settings.autoInvoiceHour,
    billingPeriodStandard: settings.billingPeriodStandard ?? "LEASE_MONTHS",
    invoiceDueDay: normalizeInvoiceDueDay(settings.invoiceDueDay),
    timezone,
  };
}

/** GET /api/v1/admin/settings/automation */
export const getAutomationSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const [settings, company] = await Promise.all([
      getOrCreateCompanySettings(companyId),
      prisma.company.findFirst({
        where: { id: companyId },
        select: { timezone: true },
      }),
    ]);

    return res.status(200).json({
      success: true,
      data: serializeAutomationSettings(
        settings,
        resolveCompanyTimeZone(company?.timezone), // Brief 15 A: never 'UTC' by default
      ),
    });
  } catch (error) {
    console.error('getAutomationSettings', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch automation settings',
    });
  }
};

/** PUT /api/v1/admin/settings/automation */
export const updateAutomationSettings = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const body = req.body as Record<string, unknown>;
    await getOrCreateCompanySettings(companyId);

    const data: Record<string, unknown> = {};

    if (body.automationEnabled !== undefined) {
      if (typeof body.automationEnabled !== 'boolean') {
        return res.status(400).json({
          success: false,
          error: 'automationEnabled must be boolean',
        });
      }
      data.automationEnabled = body.automationEnabled;
    }
    if (body.emailChannelEnabled !== undefined) {
      if (typeof body.emailChannelEnabled !== 'boolean') {
        return res.status(400).json({
          success: false,
          error: 'emailChannelEnabled must be boolean',
        });
      }
      data.emailChannelEnabled = body.emailChannelEnabled;
    }
    if (body.smsChannelEnabled !== undefined) {
      if (typeof body.smsChannelEnabled !== 'boolean') {
        return res.status(400).json({
          success: false,
          error: 'smsChannelEnabled must be boolean',
        });
      }
      data.smsChannelEnabled = body.smsChannelEnabled;
    }
    if (body.maintenanceIdleHours !== undefined) {
      const n = Number(body.maintenanceIdleHours);
      if (!Number.isFinite(n) || n < 1 || n > 24 * 90) {
        return res.status(400).json({
          success: false,
          error: 'maintenanceIdleHours must be between 1 and 2160',
        });
      }
      data.maintenanceIdleHours = Math.floor(n);
    }
    if (body.rentReminderDays !== undefined) {
      if (!Array.isArray(body.rentReminderDays)) {
        return res.status(400).json({
          success: false,
          error: 'rentReminderDays must be an array of integers',
        });
      }
      const arr = body.rentReminderDays.map((x) => Number(x)).filter((x) => Number.isFinite(x));
      if (arr.some((x) => x < 0 || x > 120)) {
        return res.status(400).json({
          success: false,
          error: 'rentReminderDays values must be 0–120',
        });
      }
      data.rentReminderDays = [...new Set(arr.map((x) => Math.floor(x)))].sort((a, b) => b - a);
    }
    if (body.leaseExpiryReminderDays !== undefined) {
      if (!Array.isArray(body.leaseExpiryReminderDays)) {
        return res.status(400).json({
          success: false,
          error: 'leaseExpiryReminderDays must be an array of integers',
        });
      }
      const arr = body.leaseExpiryReminderDays
        .map((x) => Number(x))
        .filter((x) => Number.isFinite(x));
      if (arr.some((x) => x < 0 || x > 3650)) {
        return res.status(400).json({
          success: false,
          error: 'leaseExpiryReminderDays values must be 0–3650',
        });
      }
      data.leaseExpiryReminderDays = [...new Set(arr.map((x) => Math.floor(x)))].sort(
        (a, b) => b - a,
      );
    }
    if (body.autoInvoiceEnabled !== undefined) {
      if (typeof body.autoInvoiceEnabled !== 'boolean') {
        return res.status(400).json({
          success: false,
          error: 'autoInvoiceEnabled must be boolean',
        });
      }
      data.autoInvoiceEnabled = body.autoInvoiceEnabled;
    }
    if (body.autoInvoiceDayOfMonth !== undefined) {
      const n = Number(body.autoInvoiceDayOfMonth);
      if (!Number.isFinite(n) || n < 1 || n > 28) {
        return res.status(400).json({
          success: false,
          error: 'autoInvoiceDayOfMonth must be between 1 and 28',
        });
      }
      data.autoInvoiceDayOfMonth = Math.floor(n);
    }
    if (body.autoInvoiceHour !== undefined) {
      const n = Number(body.autoInvoiceHour);
      if (!Number.isFinite(n) || n < 0 || n > 23) {
        return res.status(400).json({
          success: false,
          error: 'autoInvoiceHour must be between 0 and 23',
        });
      }
      data.autoInvoiceHour = Math.floor(n);
    }
    if (body.billingPeriodStandard !== undefined) {
      const v = String(body.billingPeriodStandard);
      if (v !== 'LEASE_MONTHS' && v !== 'CALENDAR') {
        return res.status(400).json({
          success: false,
          error: 'billingPeriodStandard must be LEASE_MONTHS or CALENDAR',
        });
      }
      data.billingPeriodStandard = v;
    }

    if (body.invoiceDueDay !== undefined) {
      const n = Number(body.invoiceDueDay);
      if (!Number.isInteger(n) || n < 1 || n > 28) {
        return res.status(400).json({
          success: false,
          error: 'invoiceDueDay must be a whole number between 1 and 28',
        });
      }
      data.invoiceDueDay = n;
    }

    if (Object.keys(data).length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No valid fields to update',
      });
    }

    const [settings, company] = await Promise.all([
      prisma.companySettings.update({
        where: { companyId },
        data: data as any,
      }),
      prisma.company.findFirst({
        where: { id: companyId },
        select: { timezone: true },
      }),
    ]);

    return res.status(200).json({
      success: true,
      data: serializeAutomationSettings(
        settings,
        resolveCompanyTimeZone(company?.timezone), // Brief 15 A: never 'UTC' by default
      ),
    });
  } catch (error) {
    console.error('updateAutomationSettings', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to update automation settings',
    });
  }
};
