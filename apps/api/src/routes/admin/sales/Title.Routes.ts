import { Router } from "express";
import { singleFileUpload } from "@/middlewares/uploadMiddleware";
import { requireModule } from "@/middlewares/module-switch";
import {
  addEvidence,
  addLink,
  checkDoubleSale,
  createChainForUnit,
  getChain,
  getChainForUnit,
  getCompleteness,
  getHold,
  getRules,
  listHolds,
  previewDoubleSale,
  printHold,
  resolveHold,
  updateChain,
} from "@/controller/admin/sales/TitleController";

/** Title evidence and double-sale holds (Brief 8 H), behind the sales module switch. */
const router = Router();

router.use(requireModule("sales"));

router.get("/rules", getRules);
router.get("/units/:unitId/chain", getChainForUnit);
router.post("/units/:unitId/chain", createChainForUnit);
router.get("/chains/:chainId", getChain);
router.patch("/chains/:chainId", updateChain);
router.post("/chains/:chainId/links", addLink);
router.post("/chains/:chainId/evidence", singleFileUpload, addEvidence);
router.get("/chains/:chainId/completeness", getCompleteness);
router.get("/deals/:dealId/double-sale", previewDoubleSale);
router.post("/deals/:dealId/double-sale", checkDoubleSale);
router.get("/holds", listHolds);
router.get("/holds/:holdId", getHold);
router.get("/holds/:holdId/print", printHold);
router.post("/holds/:holdId/resolve", resolveHold);

export default router;
