import { Router } from "express";
import {
  createUtilityCompany,
  deleteUtilityCompany,
  getUtilityCompanyById,
  listAssignableUtilityUsers,
  listUtilityCompanies,
  updateUtilityCompany,
} from "@/controller/admin/utility/UtilityCompanyController";
import {
  createUtilityCompanyUser,
  deleteUtilityCompanyUser,
  listUtilityCompanyUsers,
  updateUtilityCompanyUser,
} from "@/controller/admin/utility/UtilityCompanyUsersController";

const router = Router();

router.get("/", listUtilityCompanies);
router.get("/assignable-users", listAssignableUtilityUsers);
router.post("/", createUtilityCompany);
router.get("/:utilityCompanyId", getUtilityCompanyById);
router.put("/:utilityCompanyId", updateUtilityCompany);
router.delete("/:utilityCompanyId", deleteUtilityCompany);

router.get("/:utilityCompanyId/users", listUtilityCompanyUsers);
router.post("/:utilityCompanyId/users", createUtilityCompanyUser);
router.put("/:utilityCompanyId/users/:userId", updateUtilityCompanyUser);
router.delete("/:utilityCompanyId/users/:userId", deleteUtilityCompanyUser);

export default router;
