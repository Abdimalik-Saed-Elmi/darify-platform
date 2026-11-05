"use client";

import { useCallback, useMemo, useRef, useState, type ChangeEvent } from "react";
import { CheckCircle2, FileSpreadsheet, Loader2, XCircle } from "lucide-react";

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
import { formatUnitContext } from "@/lib/format-unit-label";
import { cn } from "@/lib/utils";
import { formatMoney } from "../../../_components/types";
import type {
  AccountRow,
  InvoiceRow,
  PaymentMethodRow,
} from "../../../_components/types";
import {
  matchRentLedgerRows,
  type LedgerImportMatch,
  type LedgerImportReviewItem,
} from "./matchRentLedgerImport";
import {
  formatLedgerDateDisplay,
  parseRentLedgerSheet,
} from "./parseRentLedgerExcel";

type Props = {
  invoices: InvoiceRow[];
  methods: PaymentMethodRow[];
  accounts: AccountRow[];
  alreadyAddedIds: Set<string>;
  disabled?: boolean;
  onApply: (matches: LedgerImportMatch[]) => void;
};

type FilterTab = "all" | "matched" | "unmatched";

function formatAllocHint(item: LedgerImportReviewItem): string {
  const parts: string[] = [];
  if (item.rentAmount > 0) parts.push(`Rent ${formatMoney(item.rentAmount)}`);
  if (item.securityAmount > 0)
    parts.push(`Security ${formatMoney(item.securityAmount)}`);
  return parts.join(" · ") || formatMoney(item.excelAmount);
}

export function ImportRentLedgerButton({
  invoices,
  methods,
  accounts,
  alreadyAddedIds,
  disabled,
  onApply,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState("");
  const [excelRowCount, setExcelRowCount] = useState(0);
  const [matches, setMatches] = useState<LedgerImportMatch[]>([]);
  const [review, setReview] = useState<LedgerImportReviewItem[]>([]);
  const [filter, setFilter] = useState<FilterTab>("all");

  const handleFile = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;

      setBusy(true);
      try {
        const XLSX = await import("xlsx");
        const buf = await file.arrayBuffer();
        // Keep Excel serials (not JS Dates) so day/month is not shifted by timezone.
        const wb = XLSX.read(buf, { type: "array", cellDates: false });
        const sheetName = wb.SheetNames[0];
        if (!sheetName) {
          adminToast({
            title: "Empty workbook",
            description: "The file has no sheets.",
            variant: "destructive",
          });
          return;
        }

        const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
          header: 1,
          defval: "",
          raw: true,
        }) as unknown[][];

        const parsed = parseRentLedgerSheet(rawRows);
        if (parsed.error || parsed.rows.length === 0) {
          adminToast({
            title: "Could not read spreadsheet",
            description: parsed.error ?? "No payment rows found.",
            variant: "destructive",
          });
          return;
        }

        const result = matchRentLedgerRows({
          ledgerRows: parsed.rows,
          invoices,
          methods,
          accounts,
          alreadyAddedIds,
        });

        setFileName(file.name);
        setExcelRowCount(parsed.rows.length);
        setMatches(result.matches);
        setReview(result.review);
        setFilter("all");
        setOpen(true);
      } catch (err) {
        console.error("Payment Excel import failed:", err);
        adminToast({
          title: "Could not read file",
          description: "Upload a valid .xlsx, .xls, or .csv file.",
          variant: "destructive",
        });
      } finally {
        setBusy(false);
      }
    },
    [accounts, alreadyAddedIds, invoices, methods],
  );

  const matchedRows = useMemo(
    () => review.filter((r) => r.status === "matched").length,
    [review],
  );
  const unmatchedRows = useMemo(
    () => review.filter((r) => r.status === "unmatched").length,
    [review],
  );
  const overBalance = matches.filter((m) => m.exceedsBalance).length;

  const visible = useMemo(() => {
    if (filter === "matched") return review.filter((r) => r.status === "matched");
    if (filter === "unmatched")
      return review.filter((r) => r.status === "unmatched");
    return review;
  }, [filter, review]);

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        className="hidden"
        accept=".xlsx,.xls,.csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
        onChange={handleFile}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 gap-1.5 text-xs"
        disabled={disabled || busy}
        onClick={() => fileRef.current?.click()}
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <FileSpreadsheet className="h-3.5 w-3.5" />
        )}
        Import Excel
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="border-b border-slate-100 px-4 py-3">
            <DialogTitle className="text-base">Import Excel payments</DialogTitle>
            <DialogDescription className="text-xs">
              {fileName ? (
                <span className="font-medium text-slate-700">{fileName}</span>
              ) : (
                "Match results"
              )}{" "}
              · {excelRowCount} Excel row{excelRowCount === 1 ? "" : "s"} ·
              Date, Particulars, Unit, Security, Rent — review matches before
              adding lines.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-3 gap-2 border-b border-slate-100 px-4 py-3 text-sm">
            <div className="rounded-md border border-slate-200 bg-slate-50/80 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Excel rows
              </p>
              <p className="text-lg font-semibold tabular-nums text-slate-900">
                {excelRowCount}
              </p>
            </div>
            <div className="rounded-md border border-emerald-100 bg-emerald-50/70 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                Matched
              </p>
              <p className="text-lg font-semibold tabular-nums text-emerald-900">
                {matchedRows}
                <span className="ml-1 text-xs font-medium text-emerald-700">
                  · {matches.length} line{matches.length === 1 ? "" : "s"}
                </span>
              </p>
            </div>
            <div className="rounded-md border border-amber-100 bg-amber-50/70 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                Unmatched
              </p>
              <p className="text-lg font-semibold tabular-nums text-amber-950">
                {unmatchedRows}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 border-b border-slate-100 px-4 py-2">
            {(
              [
                ["all", `All (${review.length})`],
                ["matched", `Matched (${matchedRows})`],
                ["unmatched", `Unmatched (${unmatchedRows})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                  filter === key
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="max-h-[52vh] overflow-y-auto px-4 py-3">
            {overBalance > 0 && (
              <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900">
                {overBalance} payment line{overBalance === 1 ? "" : "s"} use an
                Excel amount above invoice balance. Amounts are still filled —
                reduce them before recording.
              </p>
            )}

            {visible.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No rows in this filter.
              </p>
            ) : (
              <ul className="space-y-2">
                {visible.map((item, idx) => (
                  <li
                    key={`${item.excelRow}-${idx}`}
                    className={cn(
                      "rounded-lg border px-3 py-2.5 text-xs",
                      item.status === "matched"
                        ? "border-emerald-200 bg-emerald-50/40"
                        : "border-amber-200 bg-amber-50/50",
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-1.5">
                          {item.status === "matched" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                              <CheckCircle2 className="h-3 w-3" />
                              Matched
                              {item.lines.length > 1
                                ? ` · ${item.lines.length} invoices`
                                : ""}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-900">
                              <XCircle className="h-3 w-3" />
                              Unmatched
                            </span>
                          )}
                          <span className="text-[10px] font-medium text-slate-500">
                            Excel row {item.excelRow}
                          </span>
                        </div>
                        <p className="font-medium text-slate-900">
                          {item.particulars || "—"}
                          {item.apartmentNumber
                            ? ` · Unit ${item.apartmentNumber}`
                            : ""}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {formatAllocHint(item)}
                          {item.yearMonth ? ` · ${item.yearMonth}` : ""}
                          {item.bank ? ` · ${item.bank}` : ""}
                          {item.phone ? ` · ${item.phone}` : ""}
                          {item.date
                            ? ` · paid ${formatLedgerDateDisplay(item.date)}`
                            : ""}
                        </p>
                      </div>
                      <p className="shrink-0 text-right text-sm font-semibold tabular-nums text-slate-900">
                        {formatMoney(item.excelAmount)}
                      </p>
                    </div>

                    {item.status === "unmatched" && item.reason && (
                      <div className="mt-2 rounded-md border border-amber-200 bg-white/80 px-2.5 py-2 text-[11px] text-amber-950">
                        <span className="font-semibold">Why skipped: </span>
                        {item.reason}
                      </div>
                    )}

                    {item.status === "matched" && item.lines.length > 0 && (
                      <ul className="mt-2 space-y-1.5 border-t border-emerald-100/80 pt-2">
                        {item.lines.map((line) => (
                          <li
                            key={`${line.invoice.id}-${line.yearMonth}`}
                            className="flex items-start justify-between gap-3 rounded-md bg-white/70 px-2 py-1.5"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-slate-800">
                                {line.invoice.invoiceNumber}
                                <span className="font-normal text-slate-500">
                                  {" "}
                                  ·{" "}
                                  {line.invoice.tenant.displayName ||
                                    line.particulars ||
                                    "—"}
                                </span>
                              </p>
                              <p className="text-[10px] text-slate-500">
                                {formatUnitContext(
                                  line.invoice.unit.building.name,
                                  line.invoice.unit.unitNumber,
                                )}{" "}
                                · due {formatMoney(line.invoice.balance)}
                                {line.allocatedRent > 0 ||
                                line.allocatedDeposit > 0
                                  ? ` · rent ${formatMoney(line.allocatedRent)} / dep ${formatMoney(line.allocatedDeposit)}`
                                  : ""}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="font-semibold tabular-nums text-slate-900">
                                {formatMoney(line.excelAmount)}
                              </p>
                              {line.exceedsBalance && (
                                <p className="text-[10px] text-amber-700">
                                  Over balance
                                </p>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <DialogFooter className="border-t border-slate-100 px-4 py-3 sm:justify-between">
            <p className="hidden text-[11px] text-slate-500 sm:block">
              {unmatchedRows > 0
                ? `${unmatchedRows} Excel row${unmatchedRows === 1 ? "" : "s"} will not be added`
                : "All Excel payment rows matched"}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={matches.length === 0}
                className="bg-emerald-600 hover:bg-emerald-500"
                onClick={() => {
                  onApply(matches);
                  setOpen(false);
                  adminToast({
                    title: `${matches.length} payment line${matches.length === 1 ? "" : "s"} added`,
                    description:
                      unmatchedRows > 0
                        ? `${unmatchedRows} Excel row${unmatchedRows === 1 ? "" : "s"} unmatched`
                        : undefined,
                  });
                }}
              >
                Add {matches.length > 0 ? `${matches.length} ` : ""}line
                {matches.length === 1 ? "" : "s"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
