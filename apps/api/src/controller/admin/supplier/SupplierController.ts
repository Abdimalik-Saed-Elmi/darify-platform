import { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { supplierRuleMessage } from "@/services/supplier/supplier-rules";
import {
  createSupplier as create,
  listSuppliers,
  updateSupplier as update,
} from "@/services/supplier/supplier.service";

const parseBool = (value: unknown): boolean =>
  value === true || value === "true" || value === "1";

/** GET /suppliers?search=&includeInactive=true */
export const getSuppliers = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await listSuppliers(companyId, {
      search: typeof req.query.search === "string" ? req.query.search : undefined,
      includeInactive: parseBool(req.query.includeInactive),
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error fetching suppliers:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch Suppliers" });
  }
};

/** POST /suppliers { name, phone?, notes? } — also used to add one inline from Stock In. */
export const createSupplier = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await create(companyId, req.body ?? {});
    return res.status(201).json({ success: true, data, message: "Supplier added" });
  } catch (error) {
    const message = supplierRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error creating supplier:", error);
    return res.status(500).json({ success: false, error: "Failed to add Supplier" });
  }
};

/** PATCH /suppliers/:supplierId { name?, phone?, notes?, isActive? } — never deleted. */
export const updateSupplier = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await update(companyId, req.params.supplierId, req.body ?? {});
    return res.status(200).json({ success: true, data, message: "Supplier updated" });
  } catch (error) {
    const message = supplierRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error updating supplier:", error);
    return res.status(500).json({ success: false, error: "Failed to update Supplier" });
  }
};
