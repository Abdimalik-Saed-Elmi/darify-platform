import { Router } from "express";
import { getCompanyAlarms, markCompanyAlarmSeen } from "@/controller/admin/alarm/AlarmController";

/**
 * The owner's ruling B: a Company's alarm list, and a way to mark one as seen. Nothing else —
 * no assignment, no comment, no e-mail, and no delete: an alarm store that can be emptied is a
 * store nobody can trust. Mounted under /api/v1/admin, which is already authenticated and
 * ADMIN-only; the Company comes from the session inside the handlers.
 */
const alarmRoutes = Router();

alarmRoutes.get("/", getCompanyAlarms);
alarmRoutes.post("/:id/seen", markCompanyAlarmSeen);

export default alarmRoutes;
