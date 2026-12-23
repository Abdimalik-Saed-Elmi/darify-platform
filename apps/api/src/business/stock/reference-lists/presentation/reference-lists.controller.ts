import { Controller, Delete, Get, Inject, Patch, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { stockRuleMessage } from "@/services/stock/stock-rules";
import { supplierRuleMessage } from "@/services/supplier/supplier-rules";
import { CATEGORY_NAME_MAX, CATEGORY_NAME_TOO_LONG } from "@/services/stock/category-name";
import {
  INVENTORY_CATEGORIES,
  SUPPLIERS,
  UNITS_OF_MEASURE,
  type CategoryWhere,
  type InventoryCategoriesPort,
  type SuppliersPort,
  type UnitsOfMeasurePort,
} from "../application/reference-lists";
import {
  INVENTORY_CATEGORIES_ROUTES,
  INVENTORY_CATEGORY_BY_ID_ROUTES,
  SUPPLIER_BY_ID_ROUTES,
  SUPPLIERS_ROUTES,
  UNIT_OF_MEASURE_BY_ID_ROUTES,
  UNITS_OF_MEASURE_ROUTES,
} from "./reference-lists.routes";

/** UnitsOfMeasureController's and SupplierController's parseBool. */
const parseFlag = (value: unknown): boolean => value === true || value === "true" || value === "1";

/** InventoryController's parseBool (a default for undefined and null; a boolean as itself; "true" or "1"). */
const parseBool = (value: unknown, defaultVal = false): boolean => {
  if (value === undefined || value === null) return defaultVal;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value === "true" || value === "1";
  return defaultVal;
};

/**
 * THE STOCK AREA'S REFERENCE LISTS ON NESTJS (issue #189, P2-14): every route of /units-of-measure and /suppliers on
 * both mounts, and the five category routes of /inventory on both mounts - which UnitsOfMeasure.Routes.ts,
 * Supplier.Routes.ts and Inventory.Routes.ts served through UnitsOfMeasureController, SupplierController and
 * InventoryController's category handlers (the first two files deleted, the category handlers deleted from the third;
 * /inventory/items stays on Express).
 *
 * Phase 2 preserves Express behaviour, so each handler below is its Express handler transcribed: the same checks IN THE
 * SAME ORDER, the same bodies, the same log lines and the same 500 for anything thrown. In front of each route the
 * composition root runs the legacy chain exactly as Express ran it (the legacy app's front middleware, the mount's
 * guards, and on the two Units of Measure writes the route's own authorize(ADMIN)), so each handler starts where its
 * Express handler started. The category name cap is #117's (owner ruling of 6 Dec 2026), made at #189's pin on Express
 * first.
 */
@Controller()
export class ReferenceListsController {
  constructor(
    @Inject(UNITS_OF_MEASURE) private readonly units: UnitsOfMeasurePort,
    @Inject(SUPPLIERS) private readonly suppliers: SuppliersPort,
    @Inject(INVENTORY_CATEGORIES) private readonly categories: InventoryCategoriesPort,
  ) {}

  // ======================================================================== units of measure

  /** GET /units-of-measure?includeInactive=true (getUnitsOfMeasure). */
  @Get([UNITS_OF_MEASURE_ROUTES.admin, UNITS_OF_MEASURE_ROUTES.manager])
  async listUnits(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const data = await this.units.list(companyId, { includeInactive: parseFlag(req.query.includeInactive) });
      res.status(200).json({ success: true, data });
    } catch (error) {
      logger.error("Error fetching units of measure:", error);
      res.status(500).json({ success: false, error: "Failed to fetch Units of Measure" });
    }
  }

  /** POST /units-of-measure { name } - admins only (createUnitOfMeasure). */
  @Post([UNITS_OF_MEASURE_ROUTES.admin, UNITS_OF_MEASURE_ROUTES.manager])
  async createUnit(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const data = await this.units.create(companyId, req.body?.name);
      res.status(201).json({ success: true, data, message: "Unit of Measure added" });
    } catch (error) {
      const message = stockRuleMessage(error);
      if (message) {
        res.status(400).json({ success: false, error: message });
        return;
      }
      logger.error("Error creating unit of measure:", error);
      res.status(500).json({ success: false, error: "Failed to add Unit of Measure" });
    }
  }

  /** PATCH /units-of-measure/:unitId { isActive } - admins only; units are never deleted (updateUnitOfMeasure). */
  @Patch([UNIT_OF_MEASURE_BY_ID_ROUTES.admin, UNIT_OF_MEASURE_BY_ID_ROUTES.manager])
  async updateUnit(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      if (req.body?.isActive === undefined) {
        res.status(400).json({ success: false, error: "isActive is required" });
        return;
      }
      const data = await this.units.setActive(companyId, req.params.unitId, parseFlag(req.body.isActive));
      res.status(200).json({
        success: true,
        data,
        message: data.isActive ? "Unit of Measure activated" : "Unit of Measure deactivated",
      });
    } catch (error) {
      const message = stockRuleMessage(error);
      if (message) {
        res.status(400).json({ success: false, error: message });
        return;
      }
      logger.error("Error updating unit of measure:", error);
      res.status(500).json({ success: false, error: "Failed to update Unit of Measure" });
    }
  }

  // ======================================================================== suppliers

  /** GET /suppliers?search=&includeInactive=true (getSuppliers). */
  @Get([SUPPLIERS_ROUTES.admin, SUPPLIERS_ROUTES.manager])
  async listSuppliers(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const data = await this.suppliers.list(companyId, {
        search: typeof req.query.search === "string" ? req.query.search : undefined,
        includeInactive: parseFlag(req.query.includeInactive),
      });
      res.status(200).json({ success: true, data });
    } catch (error) {
      logger.error("Error fetching suppliers:", error);
      res.status(500).json({ success: false, error: "Failed to fetch Suppliers" });
    }
  }

  /** POST /suppliers { name, phone?, notes? } - also used to add one inline from Stock In (createSupplier). */
  @Post([SUPPLIERS_ROUTES.admin, SUPPLIERS_ROUTES.manager])
  async createSupplier(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const data = await this.suppliers.create(companyId, req.body ?? {});
      res.status(201).json({ success: true, data, message: "Supplier added" });
    } catch (error) {
      const message = supplierRuleMessage(error);
      if (message) {
        res.status(400).json({ success: false, error: message });
        return;
      }
      logger.error("Error creating supplier:", error);
      res.status(500).json({ success: false, error: "Failed to add Supplier" });
    }
  }

  /** PATCH /suppliers/:supplierId { name?, phone?, notes?, isActive? } - never deleted (updateSupplier). */
  @Patch([SUPPLIER_BY_ID_ROUTES.admin, SUPPLIER_BY_ID_ROUTES.manager])
  async updateSupplier(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const data = await this.suppliers.update(companyId, req.params.supplierId, req.body ?? {});
      res.status(200).json({ success: true, data, message: "Supplier updated" });
    } catch (error) {
      const message = supplierRuleMessage(error);
      if (message) {
        res.status(400).json({ success: false, error: message });
        return;
      }
      logger.error("Error updating supplier:", error);
      res.status(500).json({ success: false, error: "Failed to update Supplier" });
    }
  }

  // ======================================================================== inventory (supply) categories

  /** GET /inventory/categories?search=&includeInactive= (getInventoryCategories). */
  @Get([INVENTORY_CATEGORIES_ROUTES.admin, INVENTORY_CATEGORIES_ROUTES.manager])
  async listCategories(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const { search, includeInactive } = req.query;
      const where: CategoryWhere = { companyId };
      if (!parseBool(includeInactive, false)) {
        where.isDeleted = false;
        where.isActive = true;
      }
      if (search) {
        where.name = { contains: String(search), mode: "insensitive" };
      }

      const data = await this.categories.list(where);
      res.status(200).json({ success: true, data });
    } catch (error) {
      logger.error("Error fetching inventory categories:", error);
      res.status(500).json({
        success: false,
        error: "Failed to fetch inventory categories",
      });
    }
  }

  /** GET /inventory/categories/:categoryId (getInventoryCategoryById). */
  @Get([INVENTORY_CATEGORY_BY_ID_ROUTES.admin, INVENTORY_CATEGORY_BY_ID_ROUTES.manager])
  async getCategory(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const { categoryId } = req.params;
      const category = await this.categories.findOneWithCount({ id: categoryId, companyId, isDeleted: false });

      if (!category) {
        res.status(404).json({
          success: false,
          error: "Inventory category not found",
        });
        return;
      }

      res.status(200).json({
        success: true,
        data: category,
      });
    } catch (error) {
      logger.error("Error fetching inventory category:", error);
      res.status(500).json({
        success: false,
        error: "Failed to fetch inventory category",
      });
    }
  }

  /** POST /inventory/categories { name, description? } (createInventoryCategory). */
  @Post([INVENTORY_CATEGORIES_ROUTES.admin, INVENTORY_CATEGORIES_ROUTES.manager])
  async createCategory(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const { name, description } = req.body;
      if (!name?.trim()) {
        res.status(400).json({
          success: false,
          error: "Category name is required",
        });
        return;
      }
      if (name.trim().length > CATEGORY_NAME_MAX) {
        res.status(400).json({ success: false, error: CATEGORY_NAME_TOO_LONG });
        return;
      }

      const category = await this.categories.create({
        name: name.trim(),
        description: description?.trim() || null,
        companyId,
      });

      res.status(201).json({
        success: true,
        data: category,
        message: "Inventory category created successfully",
      });
    } catch (error: any) {
      if (error?.code === "P2002") {
        res.status(400).json({
          success: false,
          error: "A category with this name already exists for your company",
        });
        return;
      }
      logger.error("Error creating inventory category:", error);
      res.status(500).json({
        success: false,
        error: "Failed to create inventory category",
      });
    }
  }

  /** PUT /inventory/categories/:categoryId { name?, description?, isActive? } (updateInventoryCategory). */
  @Put([INVENTORY_CATEGORY_BY_ID_ROUTES.admin, INVENTORY_CATEGORY_BY_ID_ROUTES.manager])
  async updateCategory(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const { categoryId } = req.params;
      const { name, description, isActive } = req.body;

      const existing = await this.categories.findOne({ id: categoryId, companyId, isDeleted: false });
      if (!existing) {
        res.status(404).json({
          success: false,
          error: "Inventory category not found",
        });
        return;
      }

      const data: Record<string, unknown> = {};
      if (name !== undefined) {
        if (!String(name).trim()) {
          res.status(400).json({
            success: false,
            error: "Category name cannot be empty",
          });
          return;
        }
        if (String(name).trim().length > CATEGORY_NAME_MAX) {
          res.status(400).json({ success: false, error: CATEGORY_NAME_TOO_LONG });
          return;
        }
        data.name = String(name).trim();
      }
      if (description !== undefined) {
        data.description = description?.trim() || null;
      }
      if (isActive !== undefined) data.isActive = parseBool(isActive, true);

      const category = await this.categories.update(categoryId, data);

      res.status(200).json({
        success: true,
        data: category,
        message: "Inventory category updated successfully",
      });
    } catch (error: any) {
      if (error?.code === "P2002") {
        res.status(400).json({
          success: false,
          error: "A category with this name already exists for your company",
        });
        return;
      }
      logger.error("Error updating inventory category:", error);
      res.status(500).json({
        success: false,
        error: "Failed to update inventory category",
      });
    }
  }

  /** DELETE /inventory/categories/:categoryId - soft: isDeleted, isActive false (deleteInventoryCategory). */
  @Delete([INVENTORY_CATEGORY_BY_ID_ROUTES.admin, INVENTORY_CATEGORY_BY_ID_ROUTES.manager])
  async deleteCategory(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const { categoryId } = req.params;
      const existing = await this.categories.findOne({ id: categoryId, companyId, isDeleted: false });
      if (!existing) {
        res.status(404).json({
          success: false,
          error: "Inventory category not found",
        });
        return;
      }

      const itemCount = await this.categories.countLiveItems(categoryId);
      if (itemCount > 0) {
        res.status(400).json({
          success: false,
          error: "Cannot delete category that has inventory items. Reassign or remove items first.",
        });
        return;
      }

      await this.categories.markDeleted(categoryId);

      res.status(200).json({
        success: true,
        message: "Inventory category deleted successfully",
      });
    } catch (error) {
      logger.error("Error deleting inventory category:", error);
      res.status(500).json({
        success: false,
        error: "Failed to delete inventory category",
      });
    }
  }
}
