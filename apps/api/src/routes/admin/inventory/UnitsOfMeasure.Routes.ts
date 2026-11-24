import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authorize } from "@/middlewares/auth";
import {
  createUnitOfMeasure,
  getUnitsOfMeasure,
  updateUnitOfMeasure,
} from "@/controller/admin/inventory/UnitsOfMeasureController";

/**
 * A Company's Units of Measure. Mounted for admins and managers: anyone who
 * edits Supplies or Shop Products reads the list; only admins change it.
 */
const UnitsOfMeasureRoute = Router({ mergeParams: true });

UnitsOfMeasureRoute.get("/", getUnitsOfMeasure);
UnitsOfMeasureRoute.post("/", authorize(UserRole.ADMIN), createUnitOfMeasure);
UnitsOfMeasureRoute.patch("/:unitId", authorize(UserRole.ADMIN), updateUnitOfMeasure);

export default UnitsOfMeasureRoute;
