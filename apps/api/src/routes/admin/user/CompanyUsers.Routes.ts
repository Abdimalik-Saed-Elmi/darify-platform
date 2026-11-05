import { Router } from "express";
import {
  getCompanyUsers,
  getCompanyUserById,
  createCompanyUser,
  updateCompanyUser,
  deleteCompanyUser,
  toggleCompanyUserTwoFactor,
  toggleCompanyUserStatus,
} from "@/controller/admin/user/CompanyUsers.Controller";

const router = Router();

/** Base: /api/v1/admin/users */
router.get("/", getCompanyUsers);
router.post("/", createCompanyUser);
router.get("/:userId", getCompanyUserById);
router.put("/:userId", updateCompanyUser);
router.patch("/:userId/two-factor", toggleCompanyUserTwoFactor);
router.patch("/:userId/status", toggleCompanyUserStatus);
router.delete("/:userId", deleteCompanyUser);

export default router;
