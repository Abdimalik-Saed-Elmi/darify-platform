import { Router } from "express";
import { requireModule } from "@/middlewares/module-switch";
import { checkDoubleSale, getHold, listHolds, previewDoubleSale, printHold, resolveHold } from "@/controller/admin/sales/TitleController";

/**
 * Double-sale holds (Brief 8 H), behind the sales module switch.
 *
 * #194 (P2-15): the title chain itself - the rules, a Unit's chain, a chain, its completeness, and the chain's create,
 * edit, owner and evidence - is served by NestJS (src/business/sales/title-chain, wired in src/routes/nest/ported-routes.ts
 * behind this same switch, asked twice as Express asked it). What stays here decides money: the double-sale check and
 * the holds it raises, until Phase 3.
 */
const router = Router();

router.use(requireModule("sales"));

router.get("/deals/:dealId/double-sale", previewDoubleSale);
router.post("/deals/:dealId/double-sale", checkDoubleSale);
router.get("/holds", listHolds);
router.get("/holds/:holdId", getHold);
router.get("/holds/:holdId/print", printHold);
router.post("/holds/:holdId/resolve", resolveHold);

export default router;
