/**
 * A Company's alarm screen (the owner's ruling B, 14 November 2026).
 *
 *   "one list for platform staff, one for each company's administrator; newest first: what
 *    happened, when, and who or what raised it; a way to mark one as seen, and nothing else —
 *    no assignment, no comments, no e-mail."
 *
 * Two endpoints, and deliberately no third. The Company is read from the session through
 * `getCompanyIdOrRespond` and never from the request: there is no `companyId` query parameter to
 * send, and no "all companies" value to guess. That is the ruling's first hard rule at the HTTP
 * edge; the service enforces it again at the database edge.
 *
 * The platform's own alarms are not reachable from here at all: they live in a different store,
 * behind a different route, behind `authorize(GLOBAL_ADMIN)`.
 */
import type { Request, Response } from "express";
import { z } from "zod";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  ALARM_PAGE_MAX,
  ALARM_SOURCE,
  AlarmNotFoundError,
  listCompanyAlarms,
  markAlarmSeen,
} from "@/services/alarms/alarm-feed.service";

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(ALARM_PAGE_MAX).optional(),
  before: z.string().optional(),
});

/** GET /api/v1/admin/alarms — this Company's alarms, newest first. */
export const getCompanyAlarms = async (req: Request, res: Response) => {
  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return;
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ success: false, error: "Invalid query" });
  }
  try {
    const page = await listCompanyAlarms({ companyId, ...parsed.data });
    return res.json({ success: true, data: page });
  } catch (error) {
    logger.error("[ALARMS] a Company's alarm list could not be read", error);
    return res.status(500).json({ success: false, error: "Could not read the alarms" });
  }
};

/** POST /api/v1/admin/alarms/:id/seen — mark one as seen. Idempotent, and it does nothing else. */
export const markCompanyAlarmSeen = async (req: Request, res: Response) => {
  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return;
  const userId = (req as { user?: { id?: string } }).user?.id;
  if (!userId) return res.status(401).json({ success: false, error: "Not signed in" });
  const id = String(req.params.id ?? "");
  if (!id) return res.status(400).json({ success: false, error: "Alarm id required" });
  try {
    const mark = await markAlarmSeen({ source: ALARM_SOURCE.POSTING_FAILURE, alarmId: id, companyId, userId });
    return res.json({ success: true, data: mark });
  } catch (error) {
    // Another Company's alarm, a platform fault, or an id that was never real: one answer for all
    // three, so the screen cannot be used to learn that someone else's alarm exists.
    if (error instanceof AlarmNotFoundError) {
      return res.status(404).json({ success: false, error: error.message });
    }
    logger.error("[ALARMS] a Company's alarm could not be marked seen", error);
    return res.status(500).json({ success: false, error: "Could not mark the alarm as seen" });
  }
};
