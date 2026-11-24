import { Router } from "express";
import { requireModule } from "@/middlewares/module-switch";
import { singleFileUpload } from "@/middlewares/uploadMiddleware";
import {
  attachSalesDealPaper,
  closeSalesDeal,
  correctSalesDealDeposit,
  createSalesOffer,
  fallThroughSalesDeal,
  forfeitSalesDeal,
  getSalesDeal,
  listSalesDeals,
  reserveSalesDeal,
  startClosingSalesDeal,
  withdrawSalesDeal,
} from "@/controller/admin/sales/DealController";

/** /admin/sales/deals (brief 8 G), behind the sales module switch. */
const router = Router({ mergeParams: true });

router.use(requireModule("sales"));

router.get("/", listSalesDeals);
router.post("/", createSalesOffer);
router.get("/:dealId", getSalesDeal);
router.post("/:dealId/reserve", reserveSalesDeal);
router.post("/:dealId/withdraw", withdrawSalesDeal);
router.post("/:dealId/fall-through", fallThroughSalesDeal);
router.post("/:dealId/forfeit", forfeitSalesDeal);
router.post("/:dealId/start-closing", startClosingSalesDeal);
router.post("/:dealId/close", closeSalesDeal);
// brief 9 SA: G's deposit correction
router.post("/:dealId/deposit-correction", correctSalesDealDeposit);
router.post("/:dealId/documents", singleFileUpload, attachSalesDealPaper);

export default router;
