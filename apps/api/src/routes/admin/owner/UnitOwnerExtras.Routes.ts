import { Router } from "express";
import { getUnitAssignment } from "@/controller/admin/owner/UnitAssignmentController";
import { getUnitFeeSettings } from "@/controller/admin/owner/UnitFeeSettingsController";

// #207 (P3 M05): PUT / of each router (the unit assignment and the fee terms) is served by NestJS
// (src/business/pm/unit-owner-writes, through src/routes/nest/binders/ownership.ts). The reads stay here.
const assignmentRouter = Router({ mergeParams: true });
assignmentRouter.get("/", getUnitAssignment);

const feeSettingsRouter = Router({ mergeParams: true });
feeSettingsRouter.get("/", getUnitFeeSettings);

export { assignmentRouter, feeSettingsRouter };
