import { Router } from "express";
import { getPlatformAlarms, markPlatformAlarmSeen } from "@/controller/global/alarm/AlarmController";

/**
 * The owner's ruling B: the platform's alarm list (process faults), and a way to mark one as
 * seen. Mounted under /api/v1/global, which is already authenticated and GLOBAL_ADMIN-only.
 */
const platformAlarmRoutes = Router();

platformAlarmRoutes.get("/", getPlatformAlarms);
platformAlarmRoutes.post("/:id/seen", markPlatformAlarmSeen);

export default platformAlarmRoutes;
