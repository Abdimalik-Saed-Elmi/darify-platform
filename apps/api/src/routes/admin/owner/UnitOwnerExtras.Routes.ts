import { Router } from "express";
import {
  getUnitAssignment,
  upsertUnitAssignment,
} from "@/controller/admin/owner/UnitAssignmentController";
import {
  getUnitFeeSettings,
  upsertUnitFeeSettings,
} from "@/controller/admin/owner/UnitFeeSettingsController";

const assignmentRouter = Router({ mergeParams: true });
assignmentRouter.get("/", getUnitAssignment);
assignmentRouter.put("/", upsertUnitAssignment);

const feeSettingsRouter = Router({ mergeParams: true });
feeSettingsRouter.get("/", getUnitFeeSettings);
feeSettingsRouter.put("/", upsertUnitFeeSettings);

export { assignmentRouter, feeSettingsRouter };
