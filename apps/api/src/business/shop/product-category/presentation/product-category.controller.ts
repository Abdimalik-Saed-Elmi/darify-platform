import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { CATEGORY_NAME_MAX, CATEGORY_NAME_TOO_LONG } from "@/services/stock/category-name";
import { PRODUCT_CATEGORIES, type ProductCategoriesPort, type ProductCategoryWhere } from "../application/product-categories";
import { PRODUCT_CATEGORIES_ROUTES, PRODUCT_CATEGORY_BY_ID_ROUTES } from "./product-category.routes";

/** ProductController's parseBool (a default for undefined and null; a boolean as itself; "true" or "1"). */
const parseBool = (value: unknown, defaultVal = false): boolean => {
  if (value === undefined || value === null) return defaultVal;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value === "true" || value === "1";
  return defaultVal;
};

/**
 * THE SHOP'S PRODUCT CATEGORIES ON NESTJS (issue #189, P2-14): the four category routes of /pos/products on both mounts,
 * which Product.Routes.ts served through ProductController's category handlers (deleted from it; every product route
 * stays on Express).
 *
 * Phase 2 preserves Express behaviour, so each handler below is its Express handler transcribed: the same checks IN THE
 * SAME ORDER, the same bodies, the same log lines and the same 500 for anything thrown. In front of each route the
 * composition root runs the legacy chain exactly as Express ran it (the legacy app's front middleware and the mount's
 * guards). The name cap is #117's (owner ruling of 6 Dec 2026), made at #189's pin on Express first.
 */
@Controller()
export class ProductCategoryController {
  constructor(@Inject(PRODUCT_CATEGORIES) private readonly categories: ProductCategoriesPort) {}

  /** GET /pos/products/categories?search=&includeInactive= (getSaleProductCategories). */
  @Get([PRODUCT_CATEGORIES_ROUTES.admin, PRODUCT_CATEGORIES_ROUTES.manager])
  async list(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const { search, includeInactive } = req.query;
      const where: ProductCategoryWhere = { companyId };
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
      logger.error("Error fetching sale product categories:", error);
      res.status(500).json({
        success: false,
        error: "Failed to fetch product categories",
      });
    }
  }

  /** POST /pos/products/categories { name, description? } (createSaleProductCategory). */
  @Post([PRODUCT_CATEGORIES_ROUTES.admin, PRODUCT_CATEGORIES_ROUTES.manager])
  async create(@Req() req: Request, @Res() res: Response): Promise<void> {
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
        message: "Product category created successfully",
      });
    } catch (error: any) {
      if (error?.code === "P2002") {
        res.status(400).json({
          success: false,
          error: "A category with this name already exists",
        });
        return;
      }
      logger.error("Error creating sale product category:", error);
      res.status(500).json({
        success: false,
        error: "Failed to create product category",
      });
    }
  }

  /** PUT /pos/products/categories/:categoryId { name?, description?, isActive? } (updateSaleProductCategory). */
  @Put([PRODUCT_CATEGORY_BY_ID_ROUTES.admin, PRODUCT_CATEGORY_BY_ID_ROUTES.manager])
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const { categoryId } = req.params;
      const { name, description, isActive } = req.body;

      const existing = await this.categories.findOne({ id: categoryId, companyId, isDeleted: false });
      if (!existing) {
        res.status(404).json({
          success: false,
          error: "Product category not found",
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
        message: "Product category updated successfully",
      });
    } catch (error: any) {
      if (error?.code === "P2002") {
        res.status(400).json({
          success: false,
          error: "A category with this name already exists",
        });
        return;
      }
      logger.error("Error updating sale product category:", error);
      res.status(500).json({
        success: false,
        error: "Failed to update product category",
      });
    }
  }

  /** DELETE /pos/products/categories/:categoryId - soft: isDeleted, isActive false (deleteSaleProductCategory). */
  @Delete([PRODUCT_CATEGORY_BY_ID_ROUTES.admin, PRODUCT_CATEGORY_BY_ID_ROUTES.manager])
  async remove(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const { categoryId } = req.params;
      const existing = await this.categories.findOne({ id: categoryId, companyId, isDeleted: false });
      if (!existing) {
        res.status(404).json({
          success: false,
          error: "Product category not found",
        });
        return;
      }

      const productCount = await this.categories.countLiveProducts(categoryId);
      if (productCount > 0) {
        res.status(400).json({
          success: false,
          error: "Cannot delete category that has products. Reassign or remove products first.",
        });
        return;
      }

      await this.categories.markDeleted(categoryId);

      res.status(200).json({
        success: true,
        message: "Product category deleted successfully",
      });
    } catch (error) {
      logger.error("Error deleting sale product category:", error);
      res.status(500).json({
        success: false,
        error: "Failed to delete product category",
      });
    }
  }
}
