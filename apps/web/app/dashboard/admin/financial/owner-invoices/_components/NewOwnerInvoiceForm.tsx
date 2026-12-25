"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarDays,
  FileText,
  Loader2,
  RotateCcw,
  Search,
  Trash2,
  UserRound,
} from "lucide-react";

import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  OWNER_INVOICE_API,
  RATE_SOURCE_LABELS,
  formatOwnerInvoiceDate,
  formatOwnerInvoicePeriod,
  formatPeriodMonth,
  monthKey,
  ownerInvoiceKeys,
  ownerInvoiceMoney,
  summarizeOwnerInvoiceLines,
  toDayInput,
  unitCountLabel,
  type OwnerInvoiceDraft,
  type OwnerInvoiceRow,
} from "@/lib/owner-invoices";
import { FinancialFormShell } from "../../_components/FinancialFormShell";
import { FieldLabel, MonthPicker, SectionCard, Stat } from "./owner-invoice-form-ui";
import { DateInput } from "@/components/ui/date-input";

type OwnerOption = { id: string; name: string; email: string; phone?: string | null };

type EditableLine = OwnerInvoiceDraft["lines"][number] & {
  /** Text in the rate input. */
  rateInput: string;
  removed: boolean;
};

const BASE = "/dashboard/admin/financial/owner-invoices";

/** Summary bar colours, cycled per Unit Type + rate row. */
const SUMMARY_DOTS = [
  "bg-indigo-400",
  "bg-emerald-400",
  "bg-sky-400",
  "bg-amber-400",
  "bg-violet-400",
  "bg-rose-400",
  "bg-teal-400",
];

function todayInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function parseRate(input: string): number | null {
  if (input.trim() === "") return null;
  const n = Number(input);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

/**
 * New Owner Invoice: pick Owner + month; lines prefill from every Unit the
 * Owner held on the period's first day (rate from the Unit override or Unit
 * Type). Rates are editable and lines removable until the invoice is saved.
 * Layout mirrors the tenant CreateInvoiceForm (step cards + sticky summary).
 */
export function NewOwnerInvoiceForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const [ownerId, setOwnerId] = useState(searchParams.get("ownerId") ?? "");
  const [month, setMonth] = useState(searchParams.get("month") ?? monthKey());
  const [invoiceDate, setInvoiceDate] = useState(todayInput());
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [unitSearch, setUnitSearch] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);

  const { data: owners = [], isLoading: ownersLoading } = useQuery({
    queryKey: ["owners", "picker"],
    queryFn: async () => {
      const res = await apiFetch<OwnerOption[]>("/api/v1/admin/owners?limit=100");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
    staleTime: 60 * 1000,
  });

  const validMonth = /^\d{4}-\d{2}$/.test(month);
  const draftQuery = useQuery({
    queryKey: ownerInvoiceKeys.draft(ownerId, month),
    enabled: Boolean(ownerId && validMonth),
    queryFn: async () => {
      const res = await apiFetch<OwnerInvoiceDraft>(
        `${OWNER_INVOICE_API.draft}?ownerId=${ownerId}&month=${month}`,
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Could not load the owner's units");
      }
      return res.data;
    },
  });
  const draft = draftQuery.data;

  useEffect(() => {
    if (!draft) return;
    setLines(
      draft.lines.map((l) => ({
        ...l,
        rateInput: l.rate == null ? "" : String(l.rate),
        removed: false,
      })),
    );
    setDueDate(toDayInput(draft.period.defaultDueDate));
  }, [draft]);

  const active = lines.filter((l) => !l.removed);
  const removedCount = lines.length - active.length;
  const missingRate = active.filter((l) => parseRate(l.rateInput) == null);
  const summary = useMemo(
    () =>
      summarizeOwnerInvoiceLines(
        active.map((l) => ({ unitTypeName: l.unitTypeName, rate: parseRate(l.rateInput) ?? 0 })),
      ),
    [active],
  );

  const q = unitSearch.trim().toLowerCase();
  const groups = useMemo(() => {
    const map = new Map<string, { name: string; lines: EditableLine[]; all: EditableLine[] }>();
    for (const l of lines) {
      const g = map.get(l.buildingId) ?? { name: l.buildingName, lines: [], all: [] };
      g.all.push(l);
      const matches =
        !q ||
        l.unitLabel.toLowerCase().includes(q) ||
        (l.unitTypeName || "").toLowerCase().includes(q) ||
        l.buildingName.toLowerCase().includes(q);
      const needsRate = !l.removed && parseRate(l.rateInput) == null;
      if (matches && (!onlyMissing || needsRate)) g.lines.push(l);
      map.set(l.buildingId, g);
    }
    return [...map.entries()].filter(([, g]) => g.lines.length > 0);
  }, [lines, q, onlyMissing]);
  const buildingCount = useMemo(() => new Set(lines.map((l) => l.buildingId)).size, [lines]);

  const updateLine = (unitId: string, patch: Partial<EditableLine>) =>
    setLines((prev) => prev.map((l) => (l.unitId === unitId ? { ...l, ...patch } : l)));

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<OwnerInvoiceRow>(OWNER_INVOICE_API.list, {
        method: "POST",
        body: JSON.stringify({
          ownerId,
          month,
          invoiceDate: invoiceDate || undefined,
          dueDate: dueDate || undefined,
          notes: notes.trim() || undefined,
          lines: active.map((l) => ({ unitId: l.unitId, rate: parseRate(l.rateInput) ?? 0 })),
        }),
      });
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Could not create");
      return res.data;
    },
    onSuccess: (inv) => {
      adminToast({ title: `Owner invoice ${inv.invoiceNumber} created` });
      queryClient.invalidateQueries({ queryKey: ownerInvoiceKeys.all });
      queryClient.invalidateQueries({ queryKey: ["owner-ledger", ownerId] });
      router.push(`${BASE}/${inv.id}`);
    },
    onError: (e: Error) =>
      adminToast({ title: "Could not create owner invoice", description: e.message, variant: "destructive" }),
  });

  const blocker: string | null = !ownerId
    ? "Choose an owner to bill."
    : !validMonth
      ? "Pick the month to bill."
      : draftQuery.isLoading
        ? "Loading the owner's units…"
        : !draft
          ? "The owner's units could not be loaded."
          : draft.existingInvoice
            ? `${draft.owner.name} is already invoiced for ${formatPeriodMonth(month)}.`
            : active.length === 0
              ? "No units to bill."
              : missingRate.length > 0
                ? `${unitCountLabel(missingRate.length)} still need a rate (or remove them).`
                : !(summary.totalAmount > 0)
                  ? "The total must be more than zero."
                  : !dueDate
                    ? "Choose a due date."
                    : null;

  const ownerOptions = owners.map((o) => ({
    value: o.id,
    label: o.name,
    keywords: `${o.email} ${o.phone ?? ""}`,
  }));
  const owner = draft?.owner ?? owners.find((o) => o.id === ownerId) ?? null;

  const createButton = (full?: boolean) => (
    <Button
      type="button"
      className={cn(
        "h-11 bg-linear-to-r from-slate-800 to-slate-900 text-sm font-semibold shadow-sm hover:from-slate-700 hover:to-slate-800",
        full && "w-full",
      )}
      disabled={Boolean(blocker) || createMutation.isPending}
      onClick={() => createMutation.mutate()}
    >
      {createMutation.isPending ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <FileText className="mr-2 h-4 w-4" />
      )}
      Create owner invoice
      {!createMutation.isPending && summary.totalAmount > 0 && !blocker ? (
        <span className="ml-2 rounded-md bg-white/15 px-1.5 py-0.5 text-xs tabular-nums">
          {formatMoney(summary.totalAmount)}
        </span>
      ) : null}
    </Button>
  );

  return (
    <FinancialFormShell
      backHref={BASE}
      backLabel="Back to owner invoices"
      title="New Owner Invoice"
      subtitle="One owner service charge line per unit the owner held on the first day of the month."
    >
      <div className="grid gap-6 pb-28 lg:grid-cols-[minmax(0,1fr)_340px] lg:pb-0">
        <div className="min-w-0 space-y-6">
          {/* ---------------- Step 1: Owner & month ---------------- */}
          <SectionCard
            step={1}
            icon={UserRound}
            title="Owner & month"
            description="Who is billed and for which month"
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <FieldLabel required>Owner</FieldLabel>
                <SearchableSelect
                  value={ownerId}
                  onValueChange={setOwnerId}
                  options={ownerOptions}
                  placeholder={ownersLoading ? "Loading owners…" : "Select owner"}
                  searchPlaceholder="Search owners…"
                  emptyText="No owners found."
                />
              </div>
              <div className="space-y-1.5">
                <FieldLabel required>Billing month</FieldLabel>
                <MonthPicker value={month} onChange={setMonth} />
              </div>
            </div>

            {owner && (
              <div className="mt-5 overflow-hidden rounded-xl border border-slate-200">
                <div className="flex flex-wrap items-center gap-3 bg-linear-to-r from-indigo-600 to-slate-900 px-4 py-3 text-white">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-sm font-bold">
                    {(owner.name || "?").slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{owner.name}</p>
                    <p className="truncate text-xs text-white/75">
                      {[owner.phone, owner.email].filter(Boolean).join(" · ") || "No contact details"}
                    </p>
                  </div>
                  {draft && (
                    <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold">
                      {formatOwnerInvoicePeriod(draft.period.start, draft.period.end)}
                    </span>
                  )}
                </div>
                {draftQuery.isLoading ? (
                  <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <Skeleton key={i} className="h-14 rounded-xl" />
                    ))}
                  </div>
                ) : draft ? (
                  <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
                    <Stat label="Units held" value={unitCountLabel(draft.lines.length)} />
                    <Stat label="Buildings" value={buildingCount} />
                    <Stat
                      label="Without rate"
                      value={draft.unitsWithoutRate > 0 ? unitCountLabel(draft.unitsWithoutRate) : "None"}
                      tone={draft.unitsWithoutRate > 0 ? "text-amber-600" : "text-emerald-600"}
                    />
                    <Stat
                      label="Owner balance"
                      value={ownerInvoiceMoney(draft.ownerBalance)}
                      tone={(draft.ownerBalance ?? 0) < 0 ? "text-red-600" : undefined}
                    />
                  </div>
                ) : null}
              </div>
            )}

            {draft?.existingInvoice && (
              <div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  {draft.owner.name} already has owner invoice{" "}
                  <Link
                    href={`${BASE}/${draft.existingInvoice.id}`}
                    className="font-semibold underline"
                  >
                    {draft.existingInvoice.invoiceNumber}
                  </Link>{" "}
                  for {formatPeriodMonth(month)}. Cancel it first to issue a new one.
                </div>
              </div>
            )}
          </SectionCard>

          {/* ---------------- Step 2: Units ---------------- */}
          <SectionCard
            step={2}
            icon={Building2}
            title="Units billed"
            description={
              draft
                ? `${unitCountLabel(active.length)} · ${formatMoney(summary.totalAmount)} — edit a rate or remove a unit`
                : "Choose an owner and month to load their units"
            }
            flush
            aside={
              removedCount > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setLines((prev) => prev.map((l) => ({ ...l, removed: false })))}
                >
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                  Restore {removedCount} removed
                </Button>
              ) : undefined
            }
          >
            {draft && lines.length > 10 && (
              <div className="flex flex-col gap-2 border-b border-slate-100 bg-slate-50/50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={unitSearch}
                    onChange={(e) => setUnitSearch(e.target.value)}
                    placeholder="Search unit, type or building…"
                    className="h-9 bg-white pl-9"
                  />
                </div>
                {missingRate.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className={cn(
                      "h-8 text-xs",
                      onlyMissing && "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100",
                    )}
                    onClick={() => setOnlyMissing((v) => !v)}
                  >
                    <AlertCircle className="h-3.5 w-3.5" />
                    {onlyMissing ? "Show all units" : `Only ${missingRate.length} without rate`}
                  </Button>
                )}
              </div>
            )}

            {draftQuery.isLoading ? (
              <div className="space-y-2 p-5">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : draftQuery.error ? (
              <div className="flex items-center gap-2 px-5 py-8 text-sm text-red-700">
                <AlertTriangle className="h-4 w-4" />
                {(draftQuery.error as Error).message}
              </div>
            ) : draft && lines.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-5 py-14 text-center">
                <Building2 className="mb-3 h-10 w-10 text-slate-300" />
                <p className="font-medium text-slate-700">Nothing to bill</p>
                <p className="mt-1 max-w-sm text-sm text-slate-500">
                  {draft.owner.name} held no units on 1 {formatPeriodMonth(month)}.
                </p>
              </div>
            ) : draft && groups.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-5 py-14 text-center">
                <Search className="mb-3 h-10 w-10 text-slate-300" />
                <p className="font-medium text-slate-700">No matching units</p>
              </div>
            ) : draft ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-left text-[11px] uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-2.5 font-medium">Unit</th>
                      <th className="px-3 py-2.5 font-medium">Unit type</th>
                      <th className="px-3 py-2.5 font-medium">Rate source</th>
                      <th className="px-3 py-2.5 text-right font-medium">Monthly rate</th>
                      <th className="w-12 px-2 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map(([buildingId, group]) => {
                      const live = group.all.filter((l) => !l.removed);
                      const subtotal = live.reduce((s, l) => s + (parseRate(l.rateInput) ?? 0), 0);
                      return (
                        <Fragment key={buildingId}>
                          <tr className="border-b border-slate-200 bg-slate-100/70">
                            <td colSpan={3} className="px-5 py-1.5 text-xs font-semibold text-slate-700">
                              <span className="inline-flex items-center gap-1.5">
                                <Building2 className="size-3.5 text-slate-400" />
                                {group.name}
                                <span className="font-normal text-slate-400">
                                  · {unitCountLabel(live.length)}
                                </span>
                              </span>
                            </td>
                            <td className="px-3 py-1.5 text-right text-xs font-semibold tabular-nums text-slate-700">
                              {formatMoney(subtotal)}
                            </td>
                            <td />
                          </tr>
                          {group.lines.map((l) => {
                            const rate = parseRate(l.rateInput);
                            const edited = l.rate != null && rate != null && rate !== l.rate;
                            return (
                              <tr
                                key={l.unitId}
                                className={cn(
                                  "border-b border-slate-100 transition-colors hover:bg-slate-50/60",
                                  l.removed && "bg-slate-50 text-slate-400",
                                )}
                              >
                                <td className={cn("px-5 py-2 font-medium text-slate-800", l.removed && "text-slate-400 line-through")}>
                                  {l.unitLabel}
                                </td>
                                <td className="px-3 py-2 text-slate-600">{l.unitTypeName || "—"}</td>
                                <td className="px-3 py-2 text-xs text-slate-500">
                                  {l.removed ? (
                                    "Removed"
                                  ) : l.rate == null && rate == null ? (
                                    <span className="font-medium text-amber-700">No rate — enter manually</span>
                                  ) : edited || l.rate == null ? (
                                    <span className="font-medium text-indigo-600">{RATE_SOURCE_LABELS.MANUAL}</span>
                                  ) : (
                                    RATE_SOURCE_LABELS[l.rateSource]
                                  )}
                                </td>
                                <td className="px-3 py-1.5 text-right">
                                  <div className="relative ml-auto w-32">
                                    <CurrencyIcon className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                                    <Input
                                      type="number"
                                      inputMode="decimal"
                                      min={0}
                                      step="0.01"
                                      disabled={l.removed}
                                      value={l.rateInput}
                                      placeholder="0.00"
                                      onChange={(e) => updateLine(l.unitId, { rateInput: e.target.value })}
                                      className={cn(
                                        "h-8 pl-7 text-right tabular-nums",
                                        l.removed && "bg-slate-50",
                                        !l.removed && rate == null && "border-amber-400 bg-amber-50",
                                      )}
                                      aria-label={`Rate for ${l.unitLabel}`}
                                      aria-invalid={!l.removed && rate == null}
                                    />
                                  </div>
                                </td>
                                <td className="px-2 py-1.5 text-right">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className={cn(
                                      "h-8 w-8",
                                      l.removed ? "text-slate-500 hover:text-slate-900" : "text-slate-400 hover:text-red-600",
                                    )}
                                    onClick={() => updateLine(l.unitId, { removed: !l.removed })}
                                    aria-label={l.removed ? `Restore ${l.unitLabel}` : `Remove ${l.unitLabel}`}
                                  >
                                    {l.removed ? <RotateCcw className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                                  </Button>
                                </td>
                              </tr>
                            );
                          })}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-xl px-4 py-14 text-center">
                <UserRound className="mb-3 h-10 w-10 text-slate-300" />
                <p className="font-medium text-slate-700">No owner selected</p>
                <p className="mt-1 max-w-sm text-sm text-slate-500">
                  Pick an owner above — their units on the first day of the month load here.
                </p>
              </div>
            )}
          </SectionCard>

          {/* ---------------- Step 3: Dates & notes ---------------- */}
          <SectionCard
            step={3}
            icon={CalendarDays}
            title="Dates & notes"
            description="When it is issued, when it is due, and anything printed on it"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <FieldLabel>Invoice date</FieldLabel>
                <DateInput value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="h-10" />
              </div>
              <div className="space-y-1.5">
                <FieldLabel required>Due date</FieldLabel>
                <DateInput value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="h-10" />
                {draft && (
                  <p className="text-[11px] text-slate-400">
                    Default: {formatOwnerInvoiceDate(draft.period.defaultDueDate)}
                  </p>
                )}
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <FieldLabel>Notes</FieldLabel>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  placeholder="Optional — printed on the invoice"
                />
              </div>
            </div>
          </SectionCard>
        </div>

        {/* ---------------- Summary (sticky) ---------------- */}
        <aside className="min-w-0">
          <div className="space-y-4 lg:sticky lg:top-6">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="bg-linear-to-br from-slate-900 via-slate-800 to-indigo-900 px-5 py-5 text-white">
                <p className="text-[11px] font-medium uppercase tracking-widest text-white/60">
                  Invoice total
                </p>
                <p className="mt-1 text-3xl font-bold tabular-nums tracking-tight">
                  {formatMoney(summary.totalAmount)}
                </p>
                <p className="mt-1 truncate text-xs text-white/70">
                  {owner
                    ? `${owner.name} · ${validMonth ? formatPeriodMonth(month) : "—"} · ${unitCountLabel(summary.totalUnits)}`
                    : "No owner selected"}
                </p>
                {summary.rows.length > 0 && summary.totalAmount > 0 && (
                  <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-white/10">
                    {summary.rows.map((r, i) =>
                      r.amount > 0 ? (
                        <div
                          key={`${r.unitTypeName}-${r.rate}`}
                          className={cn("h-full", SUMMARY_DOTS[i % SUMMARY_DOTS.length])}
                          style={{ width: `${(r.amount / summary.totalAmount) * 100}%` }}
                        />
                      ) : null,
                    )}
                  </div>
                )}
              </div>

              <div className="px-5 py-4">
                {summary.rows.length === 0 ? (
                  <p className="py-3 text-center text-xs text-slate-400">
                    Lines by unit type and rate appear here.
                  </p>
                ) : (
                  <ul className="max-h-[320px] divide-y divide-slate-100 overflow-y-auto">
                    {summary.rows.map((r, i) => (
                      <li key={`${r.unitTypeName}-${r.rate}`} className="flex items-start gap-3 py-2.5">
                        <span
                          className={cn(
                            "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                            SUMMARY_DOTS[i % SUMMARY_DOTS.length],
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-800">{r.unitTypeName}</p>
                          <p className="truncate text-[11px] text-slate-400">
                            {unitCountLabel(r.units)} × {formatMoney(r.rate)}
                          </p>
                        </div>
                        <span className="text-sm font-semibold tabular-nums text-slate-900">
                          {formatMoney(r.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-2 flex items-center justify-between border-t border-dashed border-slate-200 pt-3">
                  <span className="text-sm font-semibold text-slate-700">
                    Total
                    <span className="ml-1.5 text-xs font-normal text-slate-400">
                      {unitCountLabel(summary.totalUnits)}
                    </span>
                  </span>
                  <span className="text-lg font-bold tabular-nums text-slate-900">
                    {formatMoney(summary.totalAmount)}
                  </span>
                </div>
                {dueDate && (
                  <p className="mt-1 text-right text-[11px] text-slate-400">
                    due {formatOwnerInvoiceDate(dueDate)}
                  </p>
                )}
              </div>

              <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4">
                {blocker && (
                  <p className="flex items-start gap-1.5 text-xs text-amber-700">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {blocker}
                  </p>
                )}
                {draft?.existingInvoice && (
                  <Link
                    href={`${BASE}/${draft.existingInvoice.id}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 underline-offset-2 hover:underline"
                  >
                    Open {draft.existingInvoice.invoiceNumber}
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                )}
                <div className="hidden lg:block">{createButton(true)}</div>
                <Button variant="outline" asChild className="hidden w-full lg:flex">
                  <Link href={BASE}>Cancel</Link>
                </Button>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile bottom bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] uppercase tracking-wide text-slate-400">
              Total · {unitCountLabel(summary.totalUnits)}
            </p>
            <p className="text-lg font-bold tabular-nums text-slate-900">{formatMoney(summary.totalAmount)}</p>
            {blocker && <p className="truncate text-[11px] text-amber-600">{blocker}</p>}
          </div>
          {createButton()}
        </div>
      </div>
    </FinancialFormShell>
  );
}
