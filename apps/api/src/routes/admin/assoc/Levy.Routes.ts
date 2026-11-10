import { Router } from "express";
// requireModule is section F's (src/middlewares/module-switch.ts, ENABLED_MODULES); this branch carries an identical copy.
import { requireModule } from "@/middlewares/module-switch";
import {
  getBudgets,
  getLevies,
  getLevyExclusions,
  getLevyNoticeHandler,
  postBudget,
  postBudgetCancellation,
  postLevyExclusion,
  postLevyRun,
} from "@/controller/admin/assoc/LevyController";

/**
 * Association budgets, levy runs and levies. Mounted on the admin router
 * (authenticate, writable Company, ADMIN) under /assoc, behind the assoc
 * module switch.
 */
const LevyRoute = Router({ mergeParams: true });

LevyRoute.use(requireModule("assoc"));
LevyRoute.post("/associations/:associationId/budgets", postBudget);
LevyRoute.get("/associations/:associationId/budgets", getBudgets);
LevyRoute.post("/associations/:associationId/budgets/:budgetId/cancel", postBudgetCancellation); // brief 11 S11 (R7-AS-6)
LevyRoute.post("/associations/:associationId/levy-runs", postLevyRun);
LevyRoute.get("/associations/:associationId/levies", getLevies);
// ----- brief 9 AS -----
LevyRoute.post("/associations/:associationId/levy-exclusions", postLevyExclusion);
LevyRoute.get("/associations/:associationId/levy-exclusions", getLevyExclusions);
LevyRoute.get("/associations/:associationId/levies/:levyId/notice", getLevyNoticeHandler);
// ----- end brief 9 AS -----

export default LevyRoute;
