import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { templateFileName, templateSheets } from "@/kernel/excel/sheet-declaration";
import { writeWorkbook } from "@/kernel/excel/workbook";
import { sheetDeclaration } from "./sheet-registry";

/** The media type Excel itself sends, so the browser opens the file rather than showing it. */
export const XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * GET /api/v1/admin/sheets/:key/template.xlsx - the template for one entity (item Z, ticket 01).
 *
 * One handler for every entity, because the workbook is rendered from the declaration and there is
 * nothing per-entity left to write. That is the whole point of the engine: adding the units sheet
 * adds a declaration, not an endpoint, and the units template is then as good as this one.
 *
 * The Module switch is applied at the route (`requireModulesFrom` reading the same registry), so
 * a template for a Module a Company does not hold never reaches this function.
 */
export const getSheetTemplate = async (req: Request, res: Response) => {
  try {
    const declaration = sheetDeclaration(req.params.key);
    if (!declaration) {
      return res.status(404).json({
        success: false,
        error: "There is no import sheet by that name",
        code: "SHEET_NOT_FOUND",
      });
    }

    const file = await writeWorkbook(templateSheets(declaration));
    res.setHeader("Content-Type", XLSX_MEDIA_TYPE);
    res.setHeader("Content-Disposition", `attachment; filename="${templateFileName(declaration)}"`);
    res.setHeader("Content-Length", String(file.length));
    // A template is the same file for every Company, but it changes when a column is added, and a
    // stale template is a file full of rejected rows. No-store is the cheap, correct answer.
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(file);
  } catch (e) {
    logger.error("Error building an import template:", e);
    return res.status(500).json({
      success: false,
      error: "Failed to build the template",
      code: "INTERNAL_ERROR",
    });
  }
};
