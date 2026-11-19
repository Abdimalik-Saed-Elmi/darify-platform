import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { datedFileName } from "@/kernel/excel/reject-file";
import { writeWorkbook } from "@/kernel/excel/workbook";
import { ExportTooLargeError } from "@/areas/core/excel/building.rows";
import { sheet } from "./sheet-registry";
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
 * ON MANAGER SCOPE. A building manager is restricted to their own buildings (`req.managerScope`), and
 * the units the list screen leaves out of a manager's counts are left out here too - computed by the
 * composition root and handed in on the request, because the helper that computes them is `pm`'s.
 * So the figures are the screen's for an administrator and for a manager alike.
 */
export const getSheetExport = async (req: Request, res: Response) => {
  try {
    const registered = sheet(req.params.key);
    if (!registered) {
      return res.status(404).json({
        success: false,
        error: "There is no export sheet by that name",
        code: "SHEET_NOT_FOUND",
      });
    }

    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    /*
     * The manager's scope, and the units the LIST screen leaves out of a manager's counts (brief
     * 17). The helper that computes those takes a Request and is mapped to `pm`, which platform may
     * not import, so the composition root computes them and leaves them on the request - the same
     * shape as every other thing this area is handed from outside. Until a review pointed it out,
     * the parameter existed and nothing ever filled it, so a manager's Units column was not the
     * screen's after all.
     */
    const withScope = req as Request & { sheetExcludeUnitIds?: readonly string[] };
    const scope = {
      ...(req.managerScope?.buildingIds?.length ? { onlyIds: req.managerScope.buildingIds } : {}),
      ...(withScope.sheetExcludeUnitIds?.length ? { excludeUnitIds: withScope.sheetExcludeUnitIds } : {}),
    };

    let result;
    try {
      result = await registered.source.readRows(companyId, req.query, scope);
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
      { name: registered.declaration.title, rows: result.rows, freezeHeader: true },
    ]);
    res.setHeader("Content-Type", XLSX_MEDIA_TYPE);
    res.setHeader("Content-Disposition", `attachment; filename="${datedFileName(registered.declaration.key)}"`);
    res.setHeader("Content-Length", String(file.length));
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(file);
  } catch (e) {
    logger.error("Error building a sheet export:", e);
    return res.status(500).json({ success: false, error: "Failed to build the export", code: "INTERNAL_ERROR" });
  }
};

