import { Router } from "express";
import { requireModule } from "@/middlewares/module-switch";
import { makeSalesController } from "@/areas/sales/sales.controller";
import { readTenancyEncumbrance } from "@/areas/pm/tenancy-encumbrance";
import { addBuildingTitleEvidence, createBuildingTitleChains } from "@/controller/admin/sales/TitleController";

/**
 * The sales API (brief 8 F), mounted at /admin/sales behind authenticate, requireWritableCompany and
 * the ADMIN role (admin/index.ts), and here behind the sales module switch.
 *
 * COMPOSITION ROOT. This is the one place sales and pm meet, and it is lawful because src/routes/**
 * is unchecked by design (code-area-map.ts CODE_UNCHECKED_GLOBS): it wires areas together. It hands
 * the sales controller pm's tenancy reader as a plain function, so a listing can say "sold subject to
 * a tenancy until D" without sales reading pm (ADR-041(c)) or core answering occupancy (ADR-005).
 * Nothing else happens here: it only calls functions the two Modules export, and names no Prisma
 * delegate (contract A8).
 */
export const salesController = makeSalesController({ readEncumbrance: (unit) => readTenancyEncumbrance(unit) });

const router = Router();
router.use(requireModule("sales"));

router.get("/units/:unitId/inventory-items", salesController.listInventory);
router.post("/units/:unitId/inventory-item", salesController.attachInventory);
router.post("/units/:unitId/inventory-item/detach", salesController.detachInventory);

// Brief 16 (contract 3.1): the Building in sales, and its title chain written to each Unit's own chain.
router.get("/buildings/:buildingId/attachments", salesController.listBuildingAttachments);
router.post("/buildings/:buildingId/attachment", salesController.attachBuilding);
router.patch("/buildings/:buildingId/attachment", salesController.updateBuildingAttachment);
router.post("/buildings/:buildingId/attachment/end", salesController.endBuildingAttachment);
router.post("/buildings/:buildingId/title-chain", createBuildingTitleChains);
router.post("/buildings/:buildingId/title-chain/evidence", addBuildingTitleEvidence);

router.get("/listings", salesController.list);
router.post("/listings", salesController.create);
router.get("/listings/:listingId", salesController.getOne);
router.patch("/listings/:listingId", salesController.update);
router.post("/listings/:listingId/state", salesController.changeState);

export default router;
