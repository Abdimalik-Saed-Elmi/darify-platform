"use client";

import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateTenantRelatedCaches } from "@/lib/admin-query-invalidation";
import { cn } from "@/lib/utils";

import {
  importRowToApiPayload,
  type TenantBulkImportResult,
  type TenantImportRow,
} from "./types";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type SheetData = {
  fileName: string;
  rows: (string | number | null | undefined)[][];
};

const COLUMN_ALIASES: Record<keyof Omit<TenantImportRow, "id" | "valid" | "errors">, string[]> = {
  displayName: ["full name", "name", "tenant name", "display name", "fullname"],
  contactPhone: ["phone", "phone number", "mobile", "contact phone", "tel"],
  contactEmail: ["email", "contact email", "e-mail"],
  title: ["title", "salutation"],
  gender: ["gender", "sex"],
  idType: ["id type", "document type", "idtype"],
  idNumber: ["id number", "id no", "passport", "national id", "idnumber", "passport number"],
  nationality: ["nationality", "country"],
  dateOfBirth: ["date of birth", "dob", "birth date", "birthdate"],
  notes: ["notes", "details", "remarks"],
  emergencyContactName: ["reference 1 name", "ref 1 name", "reference name", "emergency contact name", "ref1 name"],
  emergencyContactPhone: ["reference 1 phone", "ref 1 phone", "reference phone", "emergency contact phone", "ref1 phone"],
  reference2Name: ["reference 2 name", "ref 2 name", "ref2 name"],
  reference2Phone: ["reference 2 phone", "ref 2 phone", "ref2 phone"],
};

function cellToString(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  return String(v).trim();
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[\s_./-]+/g, " ").trim();
}

function detectColumnMap(headerRow: string[]): Partial<Record<keyof typeof COLUMN_ALIASES, number>> {
  const map: Partial<Record<keyof typeof COLUMN_ALIASES, number>> = {};
  headerRow.forEach((raw, idx) => {
    const h = normalizeHeader(raw);
    if (!h) return;
    (Object.keys(COLUMN_ALIASES) as (keyof typeof COLUMN_ALIASES)[]).forEach((field) => {
      if (map[field] !== undefined) return;
      if (COLUMN_ALIASES[field].some((alias) => h === alias || h.includes(alias))) {
        map[field] = idx;
      }
    });
  });
  return map;
}

function validateImportRow(row: TenantImportRow): TenantImportRow {
  const errors: string[] = [];
  if (!row.displayName.trim()) errors.push("Full name is required");
  if (!row.contactPhone.trim()) errors.push("Phone number is required");
  if (row.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.contactEmail.trim())) {
    errors.push("Invalid email");
  }
  return { ...row, errors, valid: errors.length === 0 };
}

function rowFromSheet(
  cells: (string | number | null | undefined)[],
  map: Partial<Record<keyof typeof COLUMN_ALIASES, number>>,
  index: number,
): TenantImportRow {
  const pick = (field: keyof typeof COLUMN_ALIASES) => {
    const col = map[field];
    return col !== undefined ? cellToString(cells[col]) : "";
  };

  return validateImportRow({
    id: `import-${index}-${Date.now()}`,
    displayName: pick("displayName"),
    contactPhone: pick("contactPhone"),
    contactEmail: pick("contactEmail"),
    title: pick("title"),
    gender: pick("gender"),
    idType: pick("idType"),
    idNumber: pick("idNumber"),
    nationality: pick("nationality"),
    dateOfBirth: pick("dateOfBirth"),
    notes: pick("notes"),
    emergencyContactName: pick("emergencyContactName"),
    emergencyContactPhone: pick("emergencyContactPhone"),
    reference2Name: pick("reference2Name"),
    reference2Phone: pick("reference2Phone"),
    valid: true,
    errors: [],
  });
}

function parseSheetToRows(sheet: SheetData): TenantImportRow[] {
  if (sheet.rows.length === 0) return [];
  const headerIdx = sheet.rows.findIndex((r) =>
    r.some((c) => cellToString(c).length > 0),
  );
  if (headerIdx < 0) return [];

  const headerRow = sheet.rows[headerIdx].map((c) => cellToString(c));
  const map = detectColumnMap(headerRow);
  const hasName = map.displayName !== undefined;
  const hasPhone = map.contactPhone !== undefined;

  const dataStart = hasName || hasPhone ? headerIdx + 1 : headerIdx;
  if (!hasName && !hasPhone && sheet.rows[dataStart]) {
    map.displayName = 0;
    map.contactPhone = 1;
    map.contactEmail = 2;
  }

  const out: TenantImportRow[] = [];
  for (let i = dataStart; i < sheet.rows.length; i++) {
    const cells = sheet.rows[i];
    if (!cells.some((c) => cellToString(c))) continue;
    out.push(rowFromSheet(cells, map, i));
  }
  return out;
}

function newEmptyRow(): TenantImportRow {
  return validateImportRow({
    id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    displayName: "",
    contactPhone: "",
    contactEmail: "",
    title: "",
    gender: "",
    idType: "",
    idNumber: "",
    nationality: "",
    dateOfBirth: "",
    notes: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    reference2Name: "",
    reference2Phone: "",
    valid: false,
    errors: ["Full name is required", "Phone number is required"],
  });
}

export default function ExcelImportDialog({ open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const [sheet, setSheet] = useState<SheetData | null>(null);
  const [rows, setRows] = useState<TenantImportRow[]>([]);
  const [importResult, setImportResult] = useState<TenantBulkImportResult | null>(null);

  useEffect(() => {
    if (open) return;
    setSheet(null);
    setRows([]);
    setImportResult(null);
  }, [open]);

  const validCount = useMemo(() => rows.filter((r) => r.valid).length, [rows]);
  const invalidCount = rows.length - validCount;

  const updateRow = useCallback((id: string, field: keyof TenantImportRow, value: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        return validateImportRow({ ...r, [field]: value });
      }),
    );
  }, []);

  const removeRow = useCallback((id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const handleFileChange = useCallback(async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) return;
      const sh = wb.Sheets[sheetName];
      const rawRows = XLSX.utils.sheet_to_json(sh, {
        header: 1,
        defval: "",
        raw: false,
      }) as (string | number | null | undefined)[][];
      const data = { fileName: file.name, rows: rawRows };
      setSheet(data);
      setImportResult(null);
      const parsed = parseSheetToRows(data);
      setRows(parsed);
      if (parsed.length === 0) {
        adminToast({
          title: "No rows found",
          description: "Check that your sheet has headers like Full Name and Phone Number.",
          variant: "destructive",
        });
      }
    } catch (err) {
      console.error("Excel parse failed:", err);
      adminToast({
        title: "Could not read file",
        description: "Upload a valid .xlsx, .xls, or .csv file.",
        variant: "destructive",
      });
    }
  }, []);

  const importMutation = useMutation({
    mutationFn: async () => {
      const validRows = rows.filter((r) => r.valid);
      if (validRows.length === 0) {
        throw new Error("Fix validation errors before importing.");
      }
      const payload = {
        tenants: validRows.map((r) => importRowToApiPayload(r)),
      };
      const res = await apiFetch<TenantBulkImportResult>(
        "/api/v1/admin/tenants/import",
        { method: "POST", body: JSON.stringify(payload) },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Import failed");
      }
      return res.data;
    },
    onSuccess: async (result) => {
      setImportResult(result);
      await invalidateTenantRelatedCaches(queryClient);
      if (result.failed === 0) {
        adminToast({
          title: "Import complete",
          description: `${result.created} tenant(s) created successfully.`,
        });
        onOpenChange(false);
      } else {
        adminToast({
          title: "Import partially complete",
          description: `${result.created} created, ${result.failed} failed.`,
          variant: "destructive",
        });
      }
    },
    onError: (e: Error) => {
      adminToast({
        title: "Import failed",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const editableFields: { key: keyof TenantImportRow; label: string; required?: boolean }[] = [
    { key: "displayName", label: "Full Name", required: true },
    { key: "contactPhone", label: "Phone", required: true },
    { key: "contactEmail", label: "Email" },
    { key: "title", label: "Title" },
    { key: "gender", label: "Gender" },
    { key: "idType", label: "ID Type" },
    { key: "idNumber", label: "ID Number" },
    { key: "nationality", label: "Nationality" },
    { key: "dateOfBirth", label: "DOB" },
    { key: "emergencyContactName", label: "Ref 1 Name" },
    { key: "emergencyContactPhone", label: "Ref 1 Phone" },
    { key: "reference2Name", label: "Ref 2 Name" },
    { key: "reference2Phone", label: "Ref 2 Phone" },
    { key: "notes", label: "Notes" },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[94vh] max-h-[94vh] w-[96vw] max-w-[1280px] flex-col gap-0 overflow-hidden rounded-2xl border border-slate-200 p-0 shadow-2xl sm:max-w-[1280px]!">
        <DialogHeader className="shrink-0 space-y-1 border-b border-slate-100 bg-linear-to-br from-slate-50 via-white to-white px-6 py-4">
          <DialogTitle className="flex items-center gap-2 text-xl font-semibold tracking-tight text-slate-900">
            <FileSpreadsheet className="h-5 w-5 text-slate-700" />
            Import Tenants
          </DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed text-slate-600">
            Upload an Excel file to preview tenant rows. Edit any cell, then import all valid
            rows in a single request.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {!sheet ? (
            <div className="flex flex-1 items-center justify-center p-8">
              <label className="flex h-64 w-full max-w-lg cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/50 px-6 text-center transition-colors hover:border-slate-400 hover:bg-slate-50">
                <Upload className="h-10 w-10 text-slate-500" />
                <div>
                  <p className="font-medium text-slate-800">Drop or click to load an Excel file</p>
                  <p className="mt-1 text-xs text-slate-500">
                    .xlsx, .xls or .csv — columns like Full Name, Phone Number, Email, Nationality
                  </p>
                </div>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  className="sr-only"
                  onChange={handleFileChange}
                />
              </label>
            </div>
          ) : (
            <>
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-white px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span className="truncate text-sm font-medium">{sheet.fileName}</span>
                  <Badge variant="outline" className="text-[10px] tabular-nums">
                    {rows.length} row{rows.length === 1 ? "" : "s"}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setRows((prev) => [...prev, newEmptyRow()])}
                  >
                    Add row
                  </Button>
                  <label className="cursor-pointer">
                    <span className="text-xs font-medium text-slate-700 underline hover:text-slate-900">
                      Change file
                    </span>
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="sr-only"
                      onChange={handleFileChange}
                    />
                  </label>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b bg-slate-50/80 px-4 py-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Valid: {validCount}
                </span>
                {invalidCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-medium text-rose-800">
                    <XCircle className="h-3.5 w-3.5" />
                    Needs fix: {invalidCount}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 text-amber-900">
                  <AlertCircle className="h-3.5 w-3.5" />
                  Required: Full Name and Phone Number
                </span>
              </div>

              <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
                <table className="w-max min-w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-20 bg-slate-100/95 backdrop-blur">
                    <tr>
                      <th className="sticky left-0 z-30 w-10 border-r border-b bg-slate-200/95 px-2 py-2 text-center text-[10px] font-semibold text-slate-500">
                        #
                      </th>
                      <th className="min-w-[72px] border-r border-b px-2 py-2 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                        Status
                      </th>
                      {editableFields.map((f) => (
                        <th
                          key={f.key}
                          className="min-w-[120px] border-r border-b px-2 py-2 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-600"
                        >
                          {f.label}
                          {f.required && <span className="ml-0.5 text-red-500">*</span>}
                        </th>
                      ))}
                      <th className="w-10 border-b px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, ri) => (
                      <tr
                        key={row.id}
                        className={cn(!row.valid && "bg-rose-50/40")}
                      >
                        <td className="sticky left-0 z-10 w-10 border-r border-b bg-slate-50 px-2 py-1 text-center font-mono text-[10px] text-slate-400">
                          {ri + 1}
                        </td>
                        <td className="border-r border-b px-2 py-1 align-top">
                          {row.valid ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <span title={row.errors.join(", ")}>
                              <XCircle className="h-4 w-4 text-rose-600" />
                            </span>
                          )}
                        </td>
                        {editableFields.map((f) => (
                          <td key={f.key} className="border-r border-b p-0 align-top">
                            <Input
                              value={String(row[f.key] ?? "")}
                              onChange={(e) => updateRow(row.id, f.key, e.target.value)}
                              className={cn(
                                "h-8 rounded-none border-0 bg-transparent text-xs shadow-none focus-visible:ring-1 focus-visible:ring-slate-300",
                                f.required &&
                                  !(row[f.key] as string)?.trim() &&
                                  "bg-rose-50/60",
                              )}
                            />
                          </td>
                        ))}
                        <td className="border-b px-1 py-1 align-top">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-slate-400 hover:text-red-600"
                            onClick={() => removeRow(row.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {importResult && importResult.failed > 0 && (
          <div className="max-h-[min(22vh,180px)] shrink-0 overflow-y-auto border-t bg-rose-50/60 px-6 py-3 text-xs text-rose-950">
            <p className="mb-2 font-semibold uppercase tracking-wide text-rose-800">
              Failed rows ({importResult.failed})
            </p>
            <ul className="space-y-1">
              {importResult.errors.map((e, i) => (
                <li key={i}>
                  Row {e.index + 1}
                  {e.displayName ? ` — ${e.displayName}` : ""}: {e.error}
                </li>
              ))}
            </ul>
          </div>
        )}

        <DialogFooter className="shrink-0 gap-2 border-t bg-white px-6 py-3">
          <div className="mr-auto text-xs text-slate-500 tabular-nums">
            {rows.length > 0
              ? `${validCount} of ${rows.length} ready to import`
              : "Upload a spreadsheet to begin"}
          </div>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            className="bg-slate-900 hover:bg-slate-800"
            disabled={importMutation.isPending || validCount === 0}
            onClick={() => importMutation.mutate()}
          >
            {importMutation.isPending
              ? "Importing…"
              : `Import ${validCount} tenant${validCount === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
