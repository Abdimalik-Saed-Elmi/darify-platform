import { Router } from "express";
import {
  createCompanyUnitType,
  createCompanyUnitTypesBulk,
  deleteCompanyUnitType,
  getCompanyUnitTypeById,
  listCompanyUnitTypes,
  updateCompanyUnitType,
} from "@/controller/admin/unit-type/UnitTypeCompanyController";

const router = Router();

router.get("/", listCompanyUnitTypes);
router.post("/bulk", createCompanyUnitTypesBulk);
router.post("/", createCompanyUnitType);
router.get("/:unitTypeId", getCompanyUnitTypeById);
router.put("/:unitTypeId", updateCompanyUnitType);
router.delete("/:unitTypeId", deleteCompanyUnitType);

export default router;
