import type { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/lib/audit-log-writer";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { readDeclaredRows, type FileRefusal, type ReadResult } from "@/kernel/excel/read-rows";
import { rejectFileName, rejectSheets } from "@/kernel/excel/reject-file";
import { maxRowsFor, type SheetDeclaration } from "@/kernel/excel/sheet-declaration";
import { writeWorkbook } from "@/kernel/excel/workbook";
import { mayCreate, type AllowanceRefusal } from "./sheet-allowance-port";
import { sheet } from "./sheet-registry";
import type { PreparedImport, SheetImporter } from "./sheet-sources";
import { XLSX_MEDIA_TYPE } from "./sheet-template.controller";

/** The authenticated user, as `authenticate` leaves it on the request. */
type WithUser = Request & { user?: { id?: string; name?: string; email?: string; role?: string } };

const who = (req: Request) => (req as WithUser).user;

/**
 * The one shape an unexpected fault takes here, so three handlers cannot describe the same failure
 * three ways - `building-attachment.controller.ts` does the same with its own `fail`.
 */
function fault(res: Response, e: unknown, what: string) {
  logger.error(`Error ${what}:`, e);
  return res.status(500).json({ success: false, error: `Failed to ${what}`, code: "INTERNAL_ERROR" });
}

/**
 * THE WAY IN (item Z, ticket 03).
 *
 *   POST /sheets/:key/dry-run      - what would happen. Writes nothing.
 *   POST /sheets/:key/import       - do it, or refuse the file whole.
 *   POST /sheets/:key/rejects.xlsx - their own file back, with a Reason column.
 *
 * All three take the uploaded file and hold no server-side state between them, so there is no
 * half-finished import sitting in memory waiting for a second request that may never come, and a
 * person can ask for the annotated file at any point. The browser already has the file.
 *
 * THE DRY RUN AND THE COMMIT ARE THE SAME DECISION. `prepare` plans once and hands back a `commit`
 * closure over that plan; the commit does not re-decide anything. A dry run that runs different code
 * from the real thing is worth less than no dry run at all, because it teaches people to trust it.
 *
 * NOTHING LANDS UNLESS EVERY ROW CAN (the owner's ruling, 19 November 2026). Ten good rows and two
 * bad ones create nothing. The existing tenant import does the opposite - it commits the good rows
 * inside one transaction with a per-row catch - and that is the behaviour being replaced.
 */

/** Rows named in the JSON report. The Excel comes back with all of them; a JSON body should not. */
const MAX_REPORTED_ROWS = 200;

const XLSX_EXTENSION = /\.xlsx$/i;

interface Loaded {
  declaration: SheetDeclaration;
  importer: SheetImporter;
  companyId: string;
  file: Express.Multer.File;
}

/** Everything the three handlers need before they differ. Responds and answers null when it cannot. */
function load(req: Request, res: Response): Loaded | null {
  const registered = sheet(req.params.key);
  if (!registered) {
    res.status(404).json({ success: false, error: "There is no import sheet by that name", code: "SHEET_NOT_FOUND" });
    return null;
  }

  const companyId = getCompanyIdOrRespond(req, res);
  if (!companyId) return null;

  const file = (req as Request & { file?: Express.Multer.File }).file;
  if (!file?.buffer?.length) {
    res.status(400).json({
      success: false,
      error: "No file was uploaded. Choose the filled-in template and try again.",
      code: "NO_FILE",
    });
    return null;
  }
  if (!XLSX_EXTENSION.test(file.originalname ?? "")) {
    res.status(400).json({
      success: false,
      error:
        `"${file.originalname}" is not a .xlsx file. Open it in Excel, choose Save As and pick ` +
        `Excel Workbook (.xlsx), then upload that.`,
      code: "NOT_XLSX",
    });
    return null;
  }
  return { declaration: registered.declaration, importer: registered.importer, companyId, file };
}

interface Planned {
  read: ReadResult;
  prepared: PreparedImport;
  /** A refusal about the whole file: the plan limit. Row reasons are on the rows. */
  allowance: AllowanceRefusal | null;
}

/** Read the file and plan it, or hand back the refusal that stopped everything. */
async function planFile(loaded: Loaded): Promise<{ ok: true; planned: Planned } | { ok: false; refusal: FileRefusal }> {
  // The sheet's own cap when it asks for less than the engine's, so the number the Instructions tab
  // promises is the number enforced here. Only the owners sheet asks (see `maxRows`).
  const read = await readDeclaredRows(loaded.declaration, loaded.file.buffer, {
    maxRows: maxRowsFor(loaded.declaration),
  });
  if (!read.ok) return { ok: false, refusal: read.refusal };

  const prepared = await loaded.importer.prepare(loaded.companyId, read.result);
  const allowance = loaded.importer.allowanceResource
    ? await mayCreate(loaded.companyId, loaded.importer.allowanceResource, prepared.willCreate)
    : null;

  return { ok: true, planned: { read: read.result, prepared, allowance } };
}

function reportOf(planned: Planned) {
  const rejectedRows = planned.prepared.rows.filter((r) => r.reasons.length > 0);
  return {
    rowsInFile: planned.prepared.rows.length,
    willCreate: planned.allowance ? 0 : planned.prepared.willCreate,
    rejected: planned.prepared.rejected,
    ignoredHeaders: planned.read.ignoredHeaders,
    rows: rejectedRows.slice(0, MAX_REPORTED_ROWS).map((r) => ({ row: r.rowNumber, reasons: r.reasons })),
    rowsNotListed: Math.max(0, rejectedRows.length - MAX_REPORTED_ROWS),
    ...(planned.allowance ? { refusal: planned.allowance } : {}),
  };
}

/** POST /sheets/:key/dry-run - what would happen if you pressed the button. */
export const postSheetDryRun = async (req: Request, res: Response) => {
  try {
    const loaded = load(req, res);
    if (!loaded) return;

    const planned = await planFile(loaded);
    if (!planned.ok) {
      return res.status(422).json({ success: false, code: planned.refusal.code, error: planned.refusal.message });
    }

    const report = reportOf(planned.planned);
    const clear = report.rejected === 0 && !planned.planned.allowance;
    return res.status(200).json({
      success: true,
      data: {
        ...report,
        // Said plainly, because "willCreate: 12, rejected: 1" has caught people out before.
        verdict: clear
          ? `${report.willCreate} new ${loaded.declaration.title.toLowerCase()} would be created.`
          : `Nothing would be created. ${report.rejected} of ${report.rowsInFile} rows cannot be used, and one row that cannot be used stops the whole file.`,
        wouldCreate: clear,
      },
    });
  } catch (e) {
    return fault(res, e, "read that file");
  }
};

/** POST /sheets/:key/import - create them, or refuse the file whole and create nothing. */
export const postSheetImport = async (req: Request, res: Response) => {
  try {
    const loaded = load(req, res);
    if (!loaded) return;

    const planned = await planFile(loaded);
    if (!planned.ok) {
      await recordRun(req, loaded, { rowsInFile: 0, rowsCreated: 0, outcome: "REJECTED", refusalCode: planned.refusal.code });
      return res.status(422).json({ success: false, code: planned.refusal.code, error: planned.refusal.message });
    }

    const report = reportOf(planned.planned);
    if (report.rejected > 0 || planned.planned.allowance) {
      await recordRun(req, loaded, {
        rowsInFile: report.rowsInFile,
        rowsCreated: 0,
        outcome: "REJECTED",
        refusalCode: planned.planned.allowance?.code ?? "ROWS_REJECTED",
      });
      return res.status(422).json({
        success: false,
        code: planned.planned.allowance?.code ?? "ROWS_REJECTED",
        error: planned.planned.allowance
          ? planned.planned.allowance.message
          : `Nothing was created. ${report.rejected} of ${report.rowsInFile} rows cannot be used. ` +
            `Download the file with the Reason column, fix those rows, and upload it again.`,
        data: report,
      });
    }

    const created = await planned.planned.prepared.commit();

    // One audit entry per record, the same shape the form writes, so a building created by import
    // looks the same in the trail as one created by hand - and says which import run made it.
    const run = await recordRun(req, loaded, {
      rowsInFile: report.rowsInFile,
      rowsCreated: created.length,
      outcome: "CREATED",
      refusalCode: null,
    });
    const actor = who(req);
    for (const record of created) {
      // What is recorded is the IMPORTER's to say, not this handler's: see SheetImporter.audit.
      const entry = loaded.importer.audit(record, {
        fileName: loaded.file.originalname ?? "(no name)",
        importRunId: run?.id ?? null,
      });
      await createAuditLog({
        action: "CREATE",
        entityType: entry.entityType,
        entityId: record.id,
        description: entry.description,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: actor?.id,
        userName: actor?.name,
        userEmail: actor?.email,
        userRole: actor?.role,
        companyId: loaded.companyId,
        metadata: entry.metadata,
      });
    }

    return res.status(201).json({
      success: true,
      data: {
        created: created.length,
        rowsInFile: report.rowsInFile,
        records: created,
        verdict: `${created.length} new ${loaded.declaration.title.toLowerCase()} created.`,
      },
    });
  } catch (e) {
    logger.error("Error importing a sheet:", e);
    // Not the shared `fault`: this one must say that nothing landed, which is the question somebody
    // asks first when an import fails.
    return res.status(500).json({
      success: false,
      error: "That import failed and nothing was created.",
      code: "INTERNAL_ERROR",
    });
  }
};

/** POST /sheets/:key/rejects.xlsx - their own rows back, with a Reason column. */
export const postSheetRejects = async (req: Request, res: Response) => {
  try {
    const loaded = load(req, res);
    if (!loaded) return;

    const planned = await planFile(loaded);
    const file = await writeWorkbook(
      planned.ok
        ? rejectSheets({
            title: loaded.declaration.title,
            headers: planned.planned.read.headers,
            rows: planned.planned.prepared.rows,
            ignoredHeaders: planned.planned.read.ignoredHeaders,
            ...(planned.planned.allowance
              ? { refusal: { code: planned.planned.allowance.code, message: planned.planned.allowance.message } }
              : {}),
          })
        : rejectSheets({
            title: loaded.declaration.title,
            headers: [],
            rows: [],
            refusal: planned.refusal,
          }),
    );

    res.setHeader("Content-Type", XLSX_MEDIA_TYPE);
    res.setHeader("Content-Disposition", `attachment; filename="${rejectFileName(loaded.declaration.key)}"`);
    res.setHeader("Content-Length", String(file.length));
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(file);
  } catch (e) {
    return fault(res, e, "read that file");
  }
};

/**
 * Who imported what, and when. A dry run writes nothing here on purpose - it changed nothing, and a
 * row per look would bury the rows that mean something.
 *
 * It must never be the reason an import fails: the buildings are already created by the time this
 * runs on the happy path, so a failure to record is logged and swallowed rather than turned into a
 * 500 that tells somebody nothing landed when it did.
 */
async function recordRun(
  req: Request,
  loaded: Loaded,
  run: { rowsInFile: number; rowsCreated: number; outcome: "CREATED" | "REJECTED"; refusalCode: string | null },
): Promise<{ id: string } | null> {
  /*
   * `byUserId ?? ""` was here, and the empty string is not a valid ObjectId: the write would have
   * thrown on every import by a request without a user, and the catch below would have swallowed it
   * - an attribution row that silently never existed, which is the exact fault this row was added to
   * fix. A review found it. `authenticate` and `authorize(ADMIN)` make a missing user impossible on
   * this route, so the honest answer is to say so out loud rather than to write a value that cannot
   * be stored.
   */
  const actor = who(req);
  if (!actor?.id) {
    logger.error(
      "Could not record an import run: the request carries no user, which authenticate should have made impossible",
    );
    return null;
  }
  try {
    return await prisma.importRun.create({
      data: {
        companyId: loaded.companyId,
        sheetKey: loaded.declaration.key,
        fileName: loaded.file.originalname ?? "(no name)",
        rowsInFile: run.rowsInFile,
        rowsCreated: run.rowsCreated,
        outcome: run.outcome,
        refusalCode: run.refusalCode,
        byUserId: actor.id,
        byUserName: actor.name ?? null,
      },
      select: { id: true },
    });
  } catch (e) {
    logger.error("Could not record an import run:", e);
    return null;
  }
}
