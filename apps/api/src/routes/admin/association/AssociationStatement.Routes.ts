import { Router } from "express";
import { requireModule } from "@/middlewares/module-switch";
import {
  getAssociationOwnerStatement,
  getAssociationStatementHandler,
  listAssociationReconciliations,
  listUnresolvedReconciliations,
  resolveReconciliation,
  runAssociationReconciliation,
} from "@/controller/admin/association/AssociationStatementController";

/** Brief 8 section E: association owner statements and the three-way reconciliation (admin). */
const router = Router({ mergeParams: true });

// Off unless the association module is switched on (section F's switch).
router.use(requireModule("assoc"));

router.get("/:associationId/owners/:personId/statement", getAssociationOwnerStatement);
router.get("/:associationId/statement", getAssociationStatementHandler); // brief 11 S11 (R7-AS-1)
router.get("/:associationId/reconciliations", listAssociationReconciliations);
router.post("/:associationId/reconciliations", runAssociationReconciliation);
// ----- brief 9 AS (A2 E-10) -----
router.get("/:associationId/reconciliations/unresolved", listUnresolvedReconciliations);
router.post("/:associationId/reconciliations/:reconciliationId/resolve", resolveReconciliation);
// ----- end brief 9 AS -----

export default router;
