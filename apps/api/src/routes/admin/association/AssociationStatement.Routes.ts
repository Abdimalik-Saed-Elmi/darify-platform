import { Router } from "express";
import { requireModule } from "@/middlewares/module-switch";
import {
  getAssociationOwnerStatement,
  listAssociationReconciliations,
  runAssociationReconciliation,
} from "@/controller/admin/association/AssociationStatementController";

/** Brief 8 section E: association owner statements and the three-way reconciliation (admin). */
const router = Router({ mergeParams: true });

// Off unless the association module is switched on (section F's switch).
router.use(requireModule("assoc"));

router.get("/:associationId/owners/:personId/statement", getAssociationOwnerStatement);
router.get("/:associationId/reconciliations", listAssociationReconciliations);
router.post("/:associationId/reconciliations", runAssociationReconciliation);

export default router;
