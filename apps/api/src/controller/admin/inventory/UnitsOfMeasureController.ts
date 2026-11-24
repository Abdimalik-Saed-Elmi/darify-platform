import { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { stockRuleMessage } from "@/services/stock/stock-rules";
import {
  createUnitOfMeasure as createUnit,
  listUnitsOfMeasure,
  setUnitOfMeasureActive,
} from "@/services/stock/units-of-measure.service";

const parseBool = (value: unknown): boolean =>
  value === true || value === "true" || value === "1";

/** GET /units-of-measure?includeInactive=true */
export const getUnitsOfMeasure = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await listUnitsOfMeasure(companyId, {
      includeInactive: parseBool(req.query.includeInactive),
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error fetching units of measure:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch Units of Measure" });
  }
};

/** POST /units-of-measure { name } — admins only. */
export const createUnitOfMeasure = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await createUnit(companyId, req.body?.name);
    return res.status(201).json({ success: true, data, message: "Unit of Measure added" });
  } catch (error) {
    const message = stockRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error creating unit of measure:", error);
    return res.status(500).json({ success: false, error: "Failed to add Unit of Measure" });
  }
};

/** PATCH /units-of-measure/:unitId { isActive } — admins only; units are never deleted. */
export const updateUnitOfMeasure = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    if (req.body?.isActive === undefined) {
      return res.status(400).json({ success: false, error: "isActive is required" });
    }
    const data = await setUnitOfMeasureActive(
      companyId,
      req.params.unitId,
      parseBool(req.body.isActive),
    );
    return res.status(200).json({
      success: true,
      data,
      message: data.isActive ? "Unit of Measure activated" : "Unit of Measure deactivated",
    });
  } catch (error) {
    const message = stockRuleMessage(error);
    if (message) return res.status(400).json({ success: false, error: message });
    logger.error("Error updating unit of measure:", error);
    return res.status(500).json({ success: false, error: "Failed to update Unit of Measure" });
  }
};
