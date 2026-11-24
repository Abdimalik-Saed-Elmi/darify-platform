"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarRange,
  CheckCircle2,
  FileStack,
  Loader2,
  Search,
  UserRound,
  XCircle,
} from "lucide-react";

import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ui/data-table-cells";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  OWNER_INVOICE_API,
  formatOwnerInvoiceDate,
  formatOwnerInvoicePeriod,
  formatPeriodMonth,
  monthKey,
  ownerInvoiceKeys,
  toDayInput,
  unitCountLabel,
  type GeneratePreviewStatus,
  type OwnerInvoiceGeneratePreview,
  type OwnerInvoiceGenerateResult,
} from "@/lib/owner-invoices";
import { MonthPicker } from "./owner-invoice-form-ui";
import { DateInput } from "@/components/ui/date-input";

const BASE = "/dashboard/admin/financial/owner-invoices";

const STATUS: Record<GeneratePreviewStatus, { label: string; tone: string; chip: string }> = {
  READY: {
    label: "Will be invoiced",
    tone: "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15",
    chip: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  ALREADY_INVOICED: {
    label: "Already invoiced",
    tone: "bg-slate-100 text-slate-600 ring-1 ring-slate-400/15",
    chip: "border-slate-200 bg-slate-50 text-slate-600",
  },
  MISSING_RATES: {
    label: "Missing rates",
    tone: "bg-amber-100 text-amber-800 ring-1 ring-amber-600/15",
    chip: "border-amber-200 bg-amber-50 text-amber-800",
  },
  OUT_OF_SCOPE: {
    label: "Outside your buildings",
    tone: "bg-slate-100 text-slate-500 ring-1 ring-slate-400/15",
    chip: "border-slate-200 bg-slate-50 text-slate-500",
  },
};
const STATUS_ORDER: GeneratePreviewStatus[] = ["READY", "MISSING_RATES", "ALREADY_INVOICED", "OUT_OF_SCOPE"];

/**
 * Generate for <month>: preview one Owner Invoice per Owner holding Units on
 * the first day, then create them. Owners already invoiced for the period are
 * skipped, so running it twice creates no duplicates. Layout mirrors the
 * tenant AutoGenerateInvoices sheet (controls, summary strip, sheet, sticky footer).
 */
export function GenerateOwnerInvoices() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(monthKey());
  const [dueDate, setDueDate] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"_all" | GeneratePreviewStatus>("_all");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState<OwnerInvoiceGenerateResult | null>(null);
  const [resultOpen, setResultOpen] = useState(false);

  const validMonth = /^\d{4}-\d{2}$/.test(month);
  const preview = useQuery({
    queryKey: ownerInvoiceKeys.preview(month),
    enabled: validMonth,
    queryFn: async () => {
      const res = await apiFetch<OwnerInvoiceGeneratePreview>(
        `${OWNER_INVOICE_API.generatePreview}?month=${month}`,
      );
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Preview failed");
      return res.data;
    },
  });
  const data = preview.data;

  useEffect(() => {
    if (data) setDueDate(toDayInput(data.period.defaultDueDate));
    setResult(null);
  }, [data?.period.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const generate = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<OwnerInvoiceGenerateResult>(OWNER_INVOICE_API.generate, {
        method: "POST",
        body: JSON.stringify({ month, dueDate: dueDate || undefined }),
      });
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Generate failed");
      return res.data;
    },
    onSuccess: (r) => {
      setConfirmOpen(false);
      setResult(r);
      setResultOpen(true);
      adminToast({
        title: `Created ${r.created.length} owner invoice${r.created.length === 1 ? "" : "s"}`,
        description: r.skipped.length ? `${r.skipped.length} owner(s) skipped` : undefined,
      });
      queryClient.invalidateQueries({ queryKey: ownerInvoiceKeys.all });
      queryClient.invalidateQueries({ queryKey: ["owner-ledger"] });
    },
    onError: (e: Error) =>
      adminToast({ title: "Generate failed", description: e.message, variant: "destructive" }),
  });

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const createdIds = useMemo(() => new Set(result?.created.map((c) => c.id) ?? []), [result]);
  const skippedBy = useMemo(
    () => new Map(result?.skipped.map((s) => [s.ownerId, s.reason]) ?? []),
    [result],
  );

  const counts = useMemo(() => {
    const c: Record<GeneratePreviewStatus, number> = {
      READY: 0,
      ALREADY_INVOICED: 0,
      MISSING_RATES: 0,
      OUT_OF_SCOPE: 0,
    };
    for (const r of rows) c[r.status] += 1;
    return c;
  }, [rows]);

  const q = search.trim().toLowerCase();
  const visibleRows = rows.filter(
    (r) =>
      (statusFilter === "_all" || r.status === statusFilter) &&
      (!q ||
        r.owner.name.toLowerCase().includes(q) ||
        r.owner.email.toLowerCase().includes(q) ||
        (r.owner.phone ?? "").toLowerCase().includes(q)),
  );

  const ready = data?.totals.ready ?? 0;
  const canGenerate = ready > 0 && Boolean(dueDate) && !generate.isPending;
  const blocker = !validMonth
    ? "Pick a month"
    : !data
      ? null
      : ready === 0
        ? "No owners are ready to invoice"
        : !dueDate
          ? "Choose a due date"
          : null;

  return (
    <div className="space-y-5 pb-28">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Link
            href={BASE}
            className="mb-2 inline-flex items-center gap-1.5 text-sm text-slate-500 transition-colors hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to owner invoices
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Generate Owner Invoices{validMonth ? ` · ${formatPeriodMonth(month)}` : ""}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            One owner invoice per owner, billing every unit they held on the first day of the
            month at its owner service charge rate. Owners already invoiced for the month are
            skipped, so running it twice creates no duplicates.
          </p>
        </div>
      </div>

      {/* Month / due date / search */}
      <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-[auto_auto_1fr_auto]">
        <div className="space-y-1.5">
          <Label className="flex items-center gap-1.5 text-xs text-slate-500">
            <CalendarRange className="size-3.5" />
            Billing month
          </Label>
          <MonthPicker value={month} onChange={setMonth} className="md:w-[220px]" />
          {data && (
            <p className="text-[11px] font-medium text-slate-500">
              {formatOwnerInvoicePeriod(data.period.start, data.period.end)}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="owner-invoice-due-date" className="text-xs text-slate-500">
            Due date
          </Label>
          <DateInput
            id="owner-invoice-due-date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="h-10 md:w-[170px]"
          />
          {data && (
            <p className="text-[11px] text-slate-400">
              Default {formatOwnerInvoiceDate(data.period.defaultDueDate)}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-slate-500">Status & search</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as "_all" | GeneratePreviewStatus)}
            >
              <SelectTrigger className="h-10 sm:w-[200px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="_all">All owners</SelectItem>
                {STATUS_ORDER.map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS[s].label} ({counts[s]})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Owner name, phone, email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-10 pl-9"
              />
            </div>
          </div>
        </div>
        <div className="flex items-end">
          {preview.isFetching && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <Loader2 className="size-3.5 animate-spin" />
              Loading…
            </span>
          )}
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(3,minmax(0,170px))_1fr]">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Owners</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {ready}
            <span className="text-sm font-normal text-slate-400"> / {data?.totals.owners ?? 0}</span>
          </p>
          <p className="text-[11px] text-slate-400">ready / holding units</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Units</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {data?.totals.units ?? 0}
          </p>
          <p className="text-[11px] text-slate-400">to bill</p>
        </div>
        <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wide text-indigo-500">Total to bill</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-indigo-900">
            {formatMoney(data?.totals.amount ?? 0)}
          </p>
          <p className="text-[11px] text-indigo-400">owner service charge</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:col-span-3 lg:col-span-1">
          {STATUS_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={statusFilter === s}
              onClick={() => setStatusFilter((cur) => (cur === s ? "_all" : s))}
              className={cn(
                "flex min-w-[120px] flex-1 items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors",
                STATUS[s].chip,
                counts[s] === 0 && "opacity-40",
                statusFilter === s && "ring-2 ring-indigo-500/40",
              )}
            >
              <span className="text-[10px] font-medium uppercase tracking-wide">{STATUS[s].label}</span>
              <span className="text-sm font-semibold tabular-nums">{counts[s]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Sheet */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-1 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Preview</h2>
            <p className="text-xs text-slate-500">
              {data
                ? `${formatOwnerInvoicePeriod(data.period.start, data.period.end)} · owners with no units are left out`
                : "Pick a month to preview"}
            </p>
          </div>
          {visibleRows.length !== rows.length && (
            <span className="text-xs text-slate-400">
              Showing {visibleRows.length} of {rows.length} owners
            </span>
          )}
        </div>

        {preview.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : preview.error ? (
          <div className="flex items-center gap-2 px-5 py-10 text-sm text-red-700">
            <AlertTriangle className="h-4 w-4" />
            {(preview.error as Error).message}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Building2 className="mb-3 h-12 w-12 text-slate-300" />
            <p className="font-medium text-slate-700">No owners to invoice</p>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              No owner held units on the first day of {validMonth ? formatPeriodMonth(month) : "this month"}.
            </p>
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Search className="mb-3 h-12 w-12 text-slate-300" />
            <p className="font-medium text-slate-700">No matching owners</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="w-10 px-4 py-2.5 text-left font-medium">#</th>
                  <th className="px-4 py-2.5 text-left font-medium">Owner</th>
                  <th className="px-4 py-2.5 text-left font-medium">Units</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                  <th className="px-4 py-2.5 text-left font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Invoice</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((r, i) => {
                  const created = r.existingInvoice ? createdIds.has(r.existingInvoice.id) : false;
                  const skipped = skippedBy.get(r.owner.id);
                  return (
                    <tr
                      key={r.owner.id}
                      className={cn(
                        "border-b border-slate-100 transition-colors hover:bg-slate-50/60",
                        r.status !== "READY" && !created && "text-slate-500",
                        created && "bg-emerald-50/40",
                      )}
                    >
                      <td className="px-4 py-2.5 text-xs tabular-nums text-slate-400">{i + 1}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-start gap-1.5">
                          <UserRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900">{r.owner.name}</p>
                            <p className="truncate text-xs text-slate-500">{r.owner.phone || r.owner.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {unitCountLabel(r.unitCount)}
                        {r.unitsWithoutRate > 0 && (
                          <span className="ml-1 text-xs font-medium text-amber-700">
                            ({r.unitsWithoutRate} without rate)
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                        {formatMoney(r.totalAmount)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex flex-wrap items-center gap-1">
                          {created ? (
                            <StatusPill
                              label="Created"
                              tone="bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15"
                            />
                          ) : (
                            <StatusPill label={STATUS[r.status].label} tone={STATUS[r.status].tone} />
                          )}
                          {skipped && (
                            <span title={skipped}>
                              <StatusPill
                                label="Skipped"
                                tone="bg-red-100 text-red-700 ring-1 ring-red-600/15"
                              />
                            </span>
                          )}
                        </span>
                        {skipped && <p className="mt-0.5 text-[11px] text-red-600">{skipped}</p>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right text-xs">
                        {r.existingInvoice ? (
                          <Link
                            href={`${BASE}/${r.existingInvoice.id}`}
                            className="font-mono font-medium text-sky-700 hover:underline"
                          >
                            {r.existingInvoice.invoiceNumber}
                          </Link>
                        ) : r.status === "MISSING_RATES" ? (
                          <Link
                            href={`${BASE}/new?ownerId=${r.owner.id}&month=${month}`}
                            className="font-medium text-amber-800 hover:underline"
                          >
                            Create manually
                          </Link>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Sticky footer */}
      <div className="sticky bottom-4 z-20">
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <span className="text-slate-600">
              <span className="font-semibold tabular-nums text-slate-900">{ready}</span> owner invoice
              {ready !== 1 ? "s" : ""} for{" "}
              <span className="font-semibold tabular-nums text-slate-900">{data?.totals.units ?? 0}</span>{" "}
              unit{data?.totals.units !== 1 ? "s" : ""}
            </span>
            <span className="text-slate-600">
              Grand total{" "}
              <span className="text-lg font-semibold tabular-nums text-slate-900">
                {formatMoney(data?.totals.amount ?? 0)}
              </span>
            </span>
            {counts.MISSING_RATES > 0 && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                <AlertTriangle className="size-3.5" />
                {counts.MISSING_RATES} owner{counts.MISSING_RATES !== 1 ? "s" : ""} skipped for missing rates
              </span>
            )}
            {blocker && <span className="text-xs text-slate-400">{blocker}</span>}
          </div>
          <div className="flex gap-2">
            {result && (
              <Button variant="outline" onClick={() => setResultOpen(true)}>
                Last result
              </Button>
            )}
            <Button
              disabled={!canGenerate}
              onClick={() => setConfirmOpen(true)}
              className="bg-indigo-600 hover:bg-indigo-500"
            >
              {generate.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <FileStack className="mr-2 h-4 w-4" />
              )}
              Generate {ready > 0 ? `${ready} owner invoice${ready !== 1 ? "s" : ""}` : "owner invoices"}
            </Button>
          </div>
        </div>
      </div>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Generate owner invoices?"
        description={`Create ${ready} owner invoice(s) for ${formatPeriodMonth(month)} covering ${unitCountLabel(data?.totals.units ?? 0)}, totalling ${formatMoney(data?.totals.amount ?? 0)}, due ${formatOwnerInvoiceDate(dueDate)}. Owners already invoiced or with missing rates are skipped.`}
        confirmLabel="Generate owner invoices"
        tone="default"
        loading={generate.isPending}
        loadingLabel="Generating…"
        preventAutoClose
        onConfirm={() => generate.mutate()}
      />

      <Dialog open={resultOpen && !!result} onOpenChange={setResultOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {result && result.skipped.length === 0 ? (
                <CheckCircle2 className="size-5 text-emerald-600" />
              ) : (
                <AlertTriangle className="size-5 text-amber-600" />
              )}
              {result?.created.length ?? 0} owner invoice{result?.created.length !== 1 ? "s" : ""} created
            </DialogTitle>
            <DialogDescription>
              {result && result.skipped.length > 0
                ? `${result.skipped.length} owner(s) skipped.`
                : `Every ready owner was billed for ${result ? formatPeriodMonth(result.period.key) : ""}.`}
            </DialogDescription>
          </DialogHeader>
          {result && result.created.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">Created</p>
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {result.created.map((c) => (
                  <li key={c.id}>
                    <Link
                      href={`${BASE}/${c.id}`}
                      className="flex items-center justify-between gap-2 rounded-md bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-800 ring-1 ring-emerald-100 hover:bg-emerald-100"
                    >
                      <span className="min-w-0 truncate">
                        <span className="font-mono font-semibold">{c.invoiceNumber}</span> · {c.ownerName}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">{formatMoney(c.totalAmount)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result && result.skipped.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">Not created</p>
              <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                {result.skipped.map((s) => (
                  <li key={s.ownerId} className="flex gap-2 rounded-md bg-red-50 px-2.5 py-1.5 text-xs text-red-800">
                    <XCircle className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      <span className="font-semibold">{s.ownerName}</span> — {s.reason}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setResultOpen(false)}>
              Keep reviewing
            </Button>
            <Button onClick={() => router.push(BASE)}>View owner invoices</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
