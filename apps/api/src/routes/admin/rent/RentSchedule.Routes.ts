import { Router } from "express";
import {
  createScheduleForLease,
  deleteRentSchedule,
  listSchedulesForLease,
  regenerateSchedules,
  updateRentSchedule,
} from "@/controller/admin/rent/RentScheduleController";

/** Mounted at /leases/:leaseId/schedules */
export const rentScheduleUnderLeaseRouter = Router({ mergeParams: true });
rentScheduleUnderLeaseRouter.post("/regenerate", regenerateSchedules);
rentScheduleUnderLeaseRouter.get("/", listSchedulesForLease);
rentScheduleUnderLeaseRouter.post("/", createScheduleForLease);

/** Mounted at /rent-schedules */
export const rentScheduleByIdRouter = Router();
rentScheduleByIdRouter.put("/:scheduleId", updateRentSchedule);
rentScheduleByIdRouter.delete("/:scheduleId", deleteRentSchedule);
