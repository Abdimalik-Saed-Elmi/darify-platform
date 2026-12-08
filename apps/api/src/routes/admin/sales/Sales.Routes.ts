import { Router } from "express";
import { requireModule } from "@/middlewares/module-switch";
import { makeSalesController } from "@/areas/sales/sales.controller";
import { readTenancyEncumbrance } from "@/areas/pm/tenancy-encumbrance";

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

// Brief 16 (contract 3.1): the Building in sales. #110 (P2-12): its periods read, its end and the building title chain
// and evidence are NestJS's (areas/sales/building-door); the attach and its amendment write money and stay here.
router.post("/buildings/:buildingId/attachment", salesController.attachBuilding);
router.patch("/buildings/:buildingId/attachment", salesController.updateBuildingAttachment);

router.get("/listings", salesController.list);
router.post("/listings", salesController.create);
router.get("/listings/:listingId", salesController.getOne);
router.patch("/listings/:listingId", salesController.update);
router.post("/listings/:listingId/state", salesController.changeState);

export default router;
