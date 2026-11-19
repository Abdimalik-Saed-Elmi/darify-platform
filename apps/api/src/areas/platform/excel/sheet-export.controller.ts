import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { writeWorkbook } from "@/kernel/excel/workbook";
import { ExportTooLargeError } from "@/areas/core/excel/building.rows";
import { sheetDeclaration } from "./sheet-registry";
import { sheetSource } from "./sheet-sources";
import { XLSX_MEDIA_TYPE } from "./sheet-template.controller";

/**
 * GET /api/v1/admin/sheets/:key/export.xlsx - one entity's records as a workbook (item Z, ticket 02).
 *
 * It takes the LIST screen's filters and answers the rows they select, with the columns the
 * declaration names - so "the export shows what the screen shows" is a mechanism rather than an
 * intention: the filters are parsed by the list endpoint's own schema and the `where` is built by the
 * function the list endpoint calls.
 *
 * The file round-trips: what comes out can be edited and fed back to the importer, because the
 * import columns are the same columns minus the export-only ones.
 *
 * ON MANAGER SCOPE. A building manager is restricted to their own buildings, from `req.managerScope`.
 * The list screen goes one step further and leaves units outside Property Management out of a
 * manager's unit count (brief 17), and this export does NOT: that helper takes a Request and is
 * mapped to `pm`, which platform may not import. So for an administrator - the only role that can
 * create buildings, and so the only one who will round-trip this file - the figures are the screen's
 * exactly; for a building manager the Units column counts every unit of their buildings. Written down
 * here rather than left for somebody to find by subtracting two numbers.
 */
export const getSheetExport = async (req: Request, res: Response) => {
  try {
    const declaration = sheetDeclaration(req.params.key);
    const source = sheetSource(req.params.key);
    if (!declaration || !source) {
      return res.status(404).json({
        success: false,
        error: "There is no export sheet by that name",
        code: "SHEET_NOT_FOUND",
      });
    }

    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const scope = req.managerScope?.buildingIds?.length ? { onlyIds: req.managerScope.buildingIds } : {};

    let result;
    try {
      result = await source.readRows(companyId, req.query, scope);
    } catch (e) {
      if (e instanceof ExportTooLargeError) {
        return res.status(400).json({ success: false, error: e.message, code: e.code, count: e.count, limit: e.cap });
      }
      throw e;
    }
    if (!result.ok) {
      return res.status(400).json({ success: false, error: result.errors });
    }

    const file = await writeWorkbook([
      { name: declaration.title, rows: result.rows, freezeHeader: true },
    ]);
    res.setHeader("Content-Type", XLSX_MEDIA_TYPE);
    res.setHeader("Content-Disposition", `attachment; filename="${exportFileName(declaration.key)}"`);
    res.setHeader("Content-Length", String(file.length));
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(file);
  } catch (e) {
    logger.error("Error building a sheet export:", e);
    return res.status(500).json({ success: false, error: "Failed to build the export", code: "INTERNAL_ERROR" });
  }
};

/** `buildings-2026-11-19.xlsx` - dated, because somebody will have four of them in a folder. */
export function exportFileName(key: string, today: Date = new Date()): string {
  return `${key}-${today.toISOString().slice(0, 10)}.xlsx`;
}
