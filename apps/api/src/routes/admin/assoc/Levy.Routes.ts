import { Router } from "express";
// requireModule is section F's (src/middlewares/module-switch.ts, ENABLED_MODULES); this branch carries an identical copy.
import { requireModule } from "@/middlewares/module-switch";
import { getBudgets, getLevies, postBudget, postLevyRun } from "@/controller/admin/assoc/LevyController";

/**
 * Association budgets, levy runs and levies. Mounted on the admin router
 * (authenticate, writable Company, ADMIN) under /assoc, behind the assoc
 * module switch.
 */
const LevyRoute = Router({ mergeParams: true });

LevyRoute.use(requireModule("assoc"));
LevyRoute.post("/associations/:associationId/budgets", postBudget);
LevyRoute.get("/associations/:associationId/budgets", getBudgets);
LevyRoute.post("/associations/:associationId/levy-runs", postLevyRun);
LevyRoute.get("/associations/:associationId/levies", getLevies);

export default LevyRoute;
