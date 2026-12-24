import { Router } from "express";
import {
  createScheduleForLease,
  regenerateSchedules,
} from "@/controller/admin/rent/RentScheduleController";

/** Mounted at /leases/:leaseId/schedules */
export const rentScheduleUnderLeaseRouter = Router({ mergeParams: true });
rentScheduleUnderLeaseRouter.post("/regenerate", regenerateSchedules);
rentScheduleUnderLeaseRouter.post("/", createScheduleForLease);

// ADR-060: GET / of the above and /rent-schedules/:scheduleId are served by NestJS (src/business/pm/leases).
