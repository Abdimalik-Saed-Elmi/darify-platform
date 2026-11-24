/**
 * The platform's alarm screen (the owner's ruling B, 14 November 2026).
 *
 * The other half of the same ruling: one list for platform staff. It reads the process-wide
 * catch's rows (`AuditLog`, action PROCESS_FAULT) — an escaped promise rejection or an uncaught
 * exception, which have no Company because this codebase has no request context and none is
 * invented (`src/lib/process-fault.ts`).
 *
 * A Company's own alarms are not reachable from here: they are a different store behind a
 * different route. Platform staff mark these as seen with no Company of their own, and the
 * service refuses a Company-scoped mark on this route for the same reason it refuses the reverse.
 */
import type { Request, Response } from "express";
import { z } from "zod";
import logger from "@/utils/logger";
import {
  ALARM_PAGE_MAX,
  ALARM_SOURCE,
  AlarmNotFoundError,
  listPlatformAlarms,
  markAlarmSeen,
} from "@/services/alarms/alarm-feed.service";

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(ALARM_PAGE_MAX).optional(),
  before: z.string().optional(),
});

/** GET /api/v1/global/alarms — the platform's process faults, newest first. */
export const getPlatformAlarms = async (req: Request, res: Response) => {
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: "Invalid query" });
  }
  try {
    const page = await listPlatformAlarms(parsed.data);
    return res.json({ success: true, data: page });
  } catch (error) {
    logger.error("[ALARMS] the platform alarm list could not be read", error);
    return res.status(500).json({ success: false, error: "Could not read the alarms" });
  }
};

/** POST /api/v1/global/alarms/:id/seen — mark one as seen. */
export const markPlatformAlarmSeen = async (req: Request, res: Response) => {
  const userId = (req as { user?: { id?: string } }).user?.id;
  if (!userId) return res.status(401).json({ success: false, error: "Not signed in" });
  const id = String(req.params.id ?? "");
  if (!id) return res.status(400).json({ success: false, error: "Alarm id required" });
  try {
    const mark = await markAlarmSeen({ source: ALARM_SOURCE.PROCESS_FAULT, alarmId: id, companyId: null, userId });
    return res.json({ success: true, data: mark });
  } catch (error) {
    if (error instanceof AlarmNotFoundError) {
      return res.status(404).json({ success: false, error: error.message });
    }
    logger.error("[ALARMS] a platform alarm could not be marked seen", error);
    return res.status(500).json({ success: false, error: "Could not mark the alarm as seen" });
  }
};
