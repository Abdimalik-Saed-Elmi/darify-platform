import { Router } from "express";
import {
  createTenant,
  createTenantUser,
  deleteTenant,
  getTenant,
  importTenantsBulk,
  listTenants,
  updateTenant,
} from "@/controller/admin/tenant/TenantController";

const router = Router();

router.get("/", listTenants);
router.post("/", createTenant);
router.post("/import", importTenantsBulk);
router.post("/:tenantId/create-user", createTenantUser);
router.get("/:tenantId", getTenant);
router.put("/:tenantId", updateTenant);
router.delete("/:tenantId", deleteTenant);

export default router;
