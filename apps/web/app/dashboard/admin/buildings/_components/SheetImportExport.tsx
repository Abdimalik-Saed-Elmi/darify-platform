"use client";

// Follows: the dialog-and-button shape the bulk-record screen used for its own import, and the local
// Button/Dialog primitives every admin screen uses (patterns 2 and 10: a validation failure is a
// toast, a refusal that needs reading is shown in place).

import { useCallback, useRef, useState } from "react";
import { Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { adminToast } from "@/lib/admin-toast";
import { SheetError } from "@/lib/sheet-files";
import {
  downloadExport,
  downloadRejects,
  downloadTemplate,
  dryRun,
  importSheet,
  type SheetDryRun,
  type SheetKey,
} from "./sheets-api";

/**
 * EXCEL IN AND OUT, FROM THE SCREEN THE TICKETS NAME (item Z, tickets 01-04; the owner's decision 7
 * of 23 November 2026: "tickets 01-04 are unmet, not descoped, and they follow the merge. Build them
 * after decision 1 lands, FROM THE BUILDINGS SCREEN as the tickets say.").
 *
 * THE DRY RUN IS THE WHOLE DESIGN, and it is ticket 03's own words: "Someone fills in the template,
 * uploads it, and sees a report BEFORE ANYTHING IS WRITTEN: how many rows will be created, and for
 * each row that will not be, the reason in a sentence. They press the button and the buildings
 * exist. If any row was bad, nothing was written and they download their own file back with a Reason
 * column filled in."
 *
 * So choosing a file does NOT import it. It asks `/dry-run`, which writes nothing, and shows what
 * the server says. The Create button appears only when the server says `wouldCreate`, and when it
 * does not, the way forward is the rejects file rather than a retry.
 *
 * ONE ROW BAD STOPS THE WHOLE FILE, and that is the server's rule, not this screen's: its own
 * sentence is "one row that cannot be used stops the whole file". **The verdict text shown here is
 * always the server's**, because its comment says it is phrased that way "because 'willCreate: 12,
 * rejected: 1' has caught people out before" - and a screen that re-words a refusal is how the two
 * come to disagree.
 *
 * WHAT THIS CANNOT YET BE SHOWN DOING, said here rather than discovered: these five routes live on
 * `spike/b23-excel` and are NOT on `phase-0/boundaries`, so until the sheet engine lands, every call
 * below answers 404 against the API this app is pointed at. The contract is copied from the
 * controller and the engine's own 99 plants cover the server side; what is unexercised is this
 * screen against a live engine.
 */
export function SheetImportExport({
  sheetKey = "buildings",
  noun = "buildings",
  /** The current list's query, so the export is "the rows and columns the screen is showing". */
  exportQuery,
}: {
  sheetKey?: SheetKey;
  noun?: string;
  exportQuery?: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<null | "template" | "export" | "dry" | "import" | "rejects">(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<SheetDryRun | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const input = useRef<HTMLInputElement | null>(null);

  const fail = useCallback((e: unknown, what: string) => {
    // The server's sentence, whenever there is one: these refusals are written to be acted on.
    const msg = e instanceof SheetError ? e.message : `Could not ${what}.`;
    setRefusal(msg);
    adminToast({ title: msg, variant: "destructive" });
  }, []);

  const reset = () => {
    setFile(null);
    setReport(null);
    setRefusal(null);
    if (input.current) input.current.value = "";
  };

  const onTemplate = async () => {
    setBusy("template");
    try {
      await downloadTemplate(sheetKey);
    } catch (e) {
      fail(e, "download the template");
    } finally {
      setBusy(null);
    }
  };

  const onExport = async () => {
    setBusy("export");
    try {
      await downloadExport(sheetKey, exportQuery);
    } catch (e) {
      fail(e, `export these ${noun}`);
    } finally {
      setBusy(null);
    }
  };

  const onPick = async (chosen: File | null) => {
    reset();
    if (!chosen) return;
    setFile(chosen);
    setBusy("dry");
    try {
      setReport(await dryRun(sheetKey, chosen));
    } catch (e) {
      fail(e, "read that file");
    } finally {
      setBusy(null);
    }
  };

  const onImport = async () => {
    if (!file) return;
    setBusy("import");
    try {
      const result = await importSheet(sheetKey, file);
      adminToast({
        title: `${result.rowsCreated ?? report?.willCreate ?? 0} ${noun} created.`,
      });
      setOpen(false);
      reset();
      // The list is a server component away; a reload is what every other create on this screen does.
      window.location.reload();
    } catch (e) {
      fail(e, `create those ${noun}`);
    } finally {
      setBusy(null);
    }
  };

  const onRejects = async () => {
    if (!file) return;
    setBusy("rejects");
    try {
      await downloadRejects(sheetKey, file);
    } catch (e) {
      fail(e, "download the file with reasons");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onTemplate}
          disabled={busy !== null}
          className="border-slate-200"
        >
          {busy === "template" ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
          )}
          Template
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onExport}
          disabled={busy !== null}
          className="border-slate-200"
        >
          {busy === "export" ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="mr-1.5 h-3.5 w-3.5" />
          )}
          Export
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            reset();
            setOpen(true);
          }}
          disabled={busy !== null}
          className="border-slate-200"
        >
          <Upload className="mr-1.5 h-3.5 w-3.5" />
          Import
        </Button>
      </div>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) reset();
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Import {noun} from Excel</DialogTitle>
            <DialogDescription>
              Choose a filled-in template. Nothing is created until you press the button, and you
              will see exactly what would happen first.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <input
              ref={input}
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => void onPick(e.target.files?.[0] ?? null)}
              className="block w-full cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white"
            />

            {busy === "dry" && (
              <p className="flex items-center text-sm text-slate-600">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Reading the file. Nothing is being written.
              </p>
            )}

            {refusal && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">
                {refusal}
              </div>
            )}

            {report && (
              <div className="space-y-3">
                {/* The server's sentence, verbatim. */}
                <p
                  className={
                    report.wouldCreate
                      ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900"
                      : "rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900"
                  }
                >
                  {report.verdict}
                </p>

                <dl className="grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Rows in file</dt>
                    <dd className="font-medium text-slate-900">{report.rowsInFile}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Would be created</dt>
                    <dd className="font-medium text-slate-900">{report.willCreate}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Cannot be used</dt>
                    <dd className="font-medium text-slate-900">{report.rejected}</dd>
                  </div>
                </dl>

                {report.ignoredHeaders.length > 0 && (
                  <p className="text-xs text-slate-500">
                    Columns the sheet has and the importer does not read:{" "}
                    {report.ignoredHeaders.join(", ")}.
                  </p>
                )}

                {report.rows.length > 0 && (
                  <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2 font-medium">Row</th>
                          <th className="px-3 py-2 font-medium">Why it cannot be used</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.rows.map((r) => (
                          <tr key={r.row} className="border-t border-slate-100">
                            <td className="px-3 py-2 align-top text-slate-900">{r.row}</td>
                            <td className="px-3 py-2 text-slate-700">{r.reasons.join(" ")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {report.rowsNotListed > 0 && (
                      <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
                        and {report.rowsNotListed} more not listed here — they are all in the file
                        below.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            {report && report.rejected > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={onRejects}
                disabled={busy !== null}
                className="border-slate-200"
              >
                {busy === "rejects" ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                )}
                Download with reasons
              </Button>
            )}
            <Button
              type="button"
              onClick={onImport}
              disabled={busy !== null || !report?.wouldCreate}
            >
              {busy === "import" && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {report?.wouldCreate
                ? `Create ${report.willCreate} ${noun}`
                : `Create ${noun}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
