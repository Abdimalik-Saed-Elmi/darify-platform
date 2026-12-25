"use client";

import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Ban,
  Building2,
  Calendar,
  ChevronDown,
  CreditCard,
  Eye,
  FileText,
  Layers,
  Loader2,
  Printer,
  Search,
  Send,
  UserRound,
  Wallet,
  Zap,
} from "lucide-react";

import Link from "@/lib/portal-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { StatusPill } from "@/components/ui/data-table-cells";
import { PrintRoot } from "@/components/print/PrintRoot";
import { DownloadOwnerInvoicePdfButton } from "@/components/pdf-html/DownloadOwnerInvoicePdfButton";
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
  isPartOfOwnerInvoice,
  ownerInvoiceKeys,
  ownerInvoiceMoney,
  unitCountLabel,
  type OwnerInvoiceDetail,
  type OwnerInvoiceLine,
  type OwnerInvoicePayment,
} from "@/lib/owner-invoices";
import { StatCard } from "../../_components/StatCard";
import { OwnerInvoiceStatusPill, ownerInvoiceCan } from "./OwnerInvoiceColumns";
import {
  OwnerPaymentActionIcons,
  OwnerPaymentDialogs,
  PaymentSourcePill,
} from "./OwnerInvoicePaymentsTable";
import { CancelWithReasonDialog, RecordOwnerPaymentDialog } from "./OwnerInvoiceDialogs";
import { OwnerInvoicePreviewDialog } from "./OwnerInvoicePreviewDialog";
import { OwnerInvoicePrintDocument } from "./OwnerInvoicePrintDocument";
import { OwnerSendDialog } from "./OwnerSendDialog";
import { ownerPdfContextEndpoint, useOwnerInvoiceDetail } from "./owner-invoice-queries";
import { ACTIVE_CASH_AND_BANK_QUERY_KEY } from "../../_components/CashAndBankAccountSelect";

// ---------------------------------------------------------------------------
// Presentational pieces (same as tenant InvoiceDetailView)
// ---------------------------------------------------------------------------

function DetailRow({ label, value }: { label: string; value?: React.ReactNode }) {
  if (value == null || value === "" || value === "—") return null;
  return (
    <div className="flex flex-col gap-1 border-b border-slate-100 py-3 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="text-sm font-medium text-slate-900 wrap-break-word sm:text-right">{value}</dd>
    </div>
  );
}

function Section({
  title,
  description,
  icon: Icon,
  iconColor = "text-slate-600",
  iconBg = "bg-slate-100",
  badge,
  action,
  headerGradient,
  flush = false,
  children,
}: {
  title: string;
  description?: string;
  icon?: React.ElementType;
  iconColor?: string;
  iconBg?: string;
  badge?: string | number;
  action?: React.ReactNode;
  headerGradient?: string;
  /** No body padding (tables). */
  flush?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header
        className={cn(
          "flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4",
          headerGradient,
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          {Icon && (
            <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", iconBg)}>
              <Icon className={cn("h-4 w-4", iconColor)} />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
            {description && <p className="truncate text-xs text-slate-500">{description}</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {badge != null && (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {badge}
            </span>
          )}
          {action}
        </div>
      </header>
      <div className={flush ? undefined : "p-5"}>{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Units billed, grouped by Building (collapsible + paged for big portfolios)
// ---------------------------------------------------------------------------

const UNITS_PER_GROUP = 25;
const COLLAPSE_ABOVE = 50;

type BuildingGroup = { id: string; name: string; lines: OwnerInvoiceLine[]; total: number };

function UnitsByBuilding({ lines }: { lines: OwnerInvoiceLine[] }) {
  const [query, setQuery] = useState("");
  const groups = useMemo<BuildingGroup[]>(() => {
    const map = new Map<string, BuildingGroup>();
    for (const l of lines) {
      const g = map.get(l.buildingId) ?? { id: l.buildingId, name: l.buildingName, lines: [], total: 0 };
      g.lines.push(l);
      g.total = Math.round((g.total + l.amount) * 100) / 100;
      map.set(l.buildingId, g);
    }
    for (const g of map.values()) {
      g.lines.sort((a, b) => a.unitLabel.localeCompare(b.unitLabel, undefined, { numeric: true }));
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [lines]);

  // Small invoices open fully; big ones start collapsed (first building open).
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(lines.length > COLLAPSE_ABOVE ? groups.slice(0, 1).map((g) => g.id) : groups.map((g) => g.id)),
  );
  const [showAll, setShowAll] = useState<Set<string>>(() => new Set());

  const q = query.trim().toLowerCase();
  const visible = groups
    .map((g) => ({
      ...g,
      shown: q
        ? g.lines.filter(
            (l) =>
              l.unitLabel.toLowerCase().includes(q) ||
              (l.unitTypeName || "").toLowerCase().includes(q) ||
              g.name.toLowerCase().includes(q),
          )
        : g.lines,
    }))
    .filter((g) => g.shown.length > 0);

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  return (
    <div>
      {(lines.length > 10 || groups.length > 1) && (
        <div className="flex flex-col gap-2 border-b border-slate-100 bg-slate-50/50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          {lines.length > 10 ? (
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search unit, type or building…"
                className="h-9 bg-white pl-9"
              />
            </div>
          ) : (
            <span />
          )}
          {groups.length > 1 && (
            <div className="flex gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setOpen(new Set(groups.map((g) => g.id)))}
              >
                Expand all
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setOpen(new Set())}
              >
                Collapse all
              </Button>
            </div>
          )}
        </div>
      )}

      {visible.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-slate-500">No units match “{query}”.</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {visible.map((g) => {
            const isOpen = q !== "" || open.has(g.id);
            const all = showAll.has(g.id);
            const rows = all ? g.shown : g.shown.slice(0, UNITS_PER_GROUP);
            return (
              <div key={g.id}>
                <button
                  type="button"
                  onClick={() => setOpen((s) => toggle(s, g.id))}
                  className="flex w-full items-center justify-between gap-3 bg-slate-50/70 px-5 py-2.5 text-left transition-colors hover:bg-slate-100/70"
                  aria-expanded={isOpen}
                >
                  <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-800">
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 shrink-0 text-slate-400 transition-transform",
                        !isOpen && "-rotate-90",
                      )}
                    />
                    <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="truncate">{g.name}</span>
                    <span className="shrink-0 text-xs font-normal text-slate-500">
                      · {q ? `${g.shown.length} of ` : ""}
                      {unitCountLabel(g.lines.length)}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-800">
                    {formatMoney(g.total)}
                  </span>
                </button>
                {isOpen && (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[480px] text-sm">
                      <thead className="text-left text-[11px] font-medium uppercase tracking-wide text-slate-400">
                        <tr className="border-t border-slate-100">
                          <th className="px-5 py-2">Unit</th>
                          <th className="px-5 py-2">Unit type</th>
                          <th className="px-5 py-2">Rate source</th>
                          <th className="px-5 py-2 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((l) => (
                          <tr key={l.id} className="border-t border-slate-100">
                            <td className="px-5 py-2 font-medium text-slate-800">{l.unitLabel}</td>
                            <td className="px-5 py-2 text-slate-600">{l.unitTypeName || "—"}</td>
                            <td className="px-5 py-2 text-xs text-slate-500">
                              {RATE_SOURCE_LABELS[l.rateSource] ?? l.rateSource}
                            </td>
                            <td className="px-5 py-2 text-right tabular-nums text-slate-900">
                              {formatMoney(l.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {g.shown.length > UNITS_PER_GROUP && (
                      <div className="border-t border-slate-100 px-5 py-2 text-center">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => setShowAll((s) => toggle(s, g.id))}
                        >
                          {all
                            ? "Show fewer"
                            : `Show all ${g.shown.length} units (${g.shown.length - UNITS_PER_GROUP} more)`}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main view
// ---------------------------------------------------------------------------

/**
 * One Owner Invoice — laid out like the tenant InvoiceDetailView: header card,
 * KPI cards, owner / billing / units / payments sections and a Quick Actions
 * sidebar. `readOnly` is the Owner portal view.
 */
export function OwnerInvoiceDetailView({
  invoiceId,
  readOnly = false,
}: {
  invoiceId: string;
  readOnly?: boolean;
}) {
  const queryClient = useQueryClient();
  const [payOpen, setPayOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [receiptToSend, setReceiptToSend] = useState<OwnerInvoicePayment | null>(null);
  const [paymentToCancel, setPaymentToCancel] = useState<OwnerInvoicePayment | null>(null);

  const pdfContextEndpoint = ownerPdfContextEndpoint(readOnly);
  const listHref = readOnly
    ? "/dashboard/property_owner/owner-invoices"
    : "/dashboard/admin/financial/owner-invoices";

  const { data: invoice, isLoading, error } = useOwnerInvoiceDetail(invoiceId, readOnly);

  const cancelInvoice = useMutation({
    mutationFn: async (reason: string) => {
      const res = await apiFetch(OWNER_INVOICE_API.cancel(invoiceId), {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      if (!res.success) throw new Error(formatApiError(res.error) || "Could not cancel");
    },
    onSuccess: () => {
      adminToast({ title: "Owner invoice cancelled" });
      setCancelOpen(false);
      queryClient.invalidateQueries({ queryKey: ownerInvoiceKeys.all });
      if (invoice) queryClient.invalidateQueries({ queryKey: ["owner-ledger", invoice.owner.id] });
      queryClient.invalidateQueries({ queryKey: ["financial-accounts"] });
      queryClient.invalidateQueries({ queryKey: ACTIVE_CASH_AND_BANK_QUERY_KEY });
    },
    onError: (e: Error) =>
      adminToast({ title: "Cannot cancel", description: e.message, variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
      </div>
    );
  }
  if (error || !invoice) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
        <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-destructive/10">
          <AlertTriangle className="size-6 text-destructive" />
        </div>
        <h3 className="text-sm font-semibold">Owner invoice not available</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {(error as Error)?.message || "Owner invoice not found"}
        </p>
        <Button variant="outline" size="sm" className="mt-4" asChild>
          <Link href={listHref}>Back to owner invoices</Link>
        </Button>
      </div>
    );
  }

  const cancelled = invoice.status === "CANCELLED";
  const activePayments = invoice.payments.filter((p) => !p.isCancelled);
  const can = ownerInvoiceCan(invoice);
  const canSend = !readOnly && can.send;
  const canPay = !readOnly && can.pay;
  const canCancel = !readOnly && can.cancel;
  // A manager's part of an invoice that also has units outside his buildings: its payments are not his to split.
  const part = isPartOfOwnerInvoice(invoice);
  const paidPct =
    invoice.totalAmount > 0 ? Math.min(100, ((invoice.paidAmount ?? 0) / invoice.totalAmount) * 100) : 0;
  const buildingCount = new Set(invoice.lines.map((l) => l.buildingId)).size;
  const payments = [...invoice.payments].sort(
    (a, b) => new Date(b.createdAt ?? b.paidAt).getTime() - new Date(a.createdAt ?? a.paidAt).getTime(),
  );

  const requestCancel = () => {
    if (activePayments.length > 0) {
      adminToast({
        title: "Cancel the payments first",
        description: `${invoice.invoiceNumber} has ${activePayments.length} active payment(s). Cancel them before cancelling the owner invoice.`,
        variant: "destructive",
      });
      return;
    }
    setCancelOpen(true);
  };

  const ownerName = readOnly ? (
    invoice.owner.name
  ) : (
    <Link
      href={`/dashboard/admin/owners/${invoice.owner.id}?tab=invoices`}
      className="text-sky-700 hover:text-sky-800 hover:underline"
    >
      {invoice.owner.name}
    </Link>
  );

  return (
    <div className="space-y-6 pb-10">
      <div className="space-y-6 print:hidden">
        {/* Breadcrumb */}
        <nav className="text-sm text-slate-500">
          <Link href={listHref} className="transition-colors hover:text-slate-900">
            Owner invoices
          </Link>
          <span className="mx-2 text-slate-300">/</span>
          <span className="font-medium text-slate-900">{invoice.invoiceNumber}</span>
        </nav>

        {/* Header card */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="h-1.5 bg-linear-to-r from-indigo-500 via-purple-500 to-pink-500" />
          <div className="flex flex-col gap-5 px-5 py-5 md:flex-row md:items-start md:justify-between md:px-8 md:py-6">
            <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-50 to-purple-50 shadow-sm ring-1 ring-indigo-100 md:h-[72px] md:w-[72px]">
                <FileText className="h-8 w-8 text-indigo-500" />
              </div>
              <div className="min-w-0 space-y-2">
                <OwnerInvoiceStatusPill row={invoice} />
                <h1 className="font-mono text-xl font-bold tracking-tight text-slate-900 md:text-2xl">
                  {invoice.invoiceNumber}
                </h1>
                <p className="text-sm text-slate-500">
                  Owner service charge · {formatPeriodMonth(invoice.periodStart)} · {invoice.owner.name} ·{" "}
                  {unitCountLabel(invoice.unitCount)}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setPreviewOpen(true)}>
                <Eye className="mr-1.5 h-4 w-4" />
                Preview
              </Button>
              <DownloadOwnerInvoicePdfButton
                invoice={invoice}
                label="Download PDF"
                pdfContextEndpoint={pdfContextEndpoint}
              />
              <Button variant="outline" size="sm" onClick={() => window.print()}>
                <Printer className="mr-1.5 h-4 w-4" />
                Print
              </Button>
              {canSend && (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  onClick={() => setSendOpen(true)}
                >
                  <Send className="mr-1.5 h-4 w-4" />
                  Send
                </Button>
              )}
              {canPay && (
                <Button
                  size="sm"
                  className="bg-linear-to-r from-emerald-600 to-teal-600 shadow-sm hover:from-emerald-500 hover:to-teal-500"
                  onClick={() => setPayOpen(true)}
                >
                  <CreditCard className="mr-1.5 h-4 w-4" />
                  Record Payment
                </Button>
              )}
              {canCancel && (
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={cancelInvoice.isPending}
                  onClick={requestCancel}
                >
                  <Ban className="mr-1.5 h-4 w-4" />
                  Cancel
                </Button>
              )}
            </div>
          </div>
        </div>

        {cancelled && (
          <div className="flex items-start gap-3 rounded-xl border border-slate-300 bg-slate-100 p-4 text-sm text-slate-700">
            <Ban className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Cancelled {formatOwnerInvoiceDate(invoice.cancelledAt)}</p>
              {invoice.cancelReason && <p className="mt-0.5">{invoice.cancelReason}</p>}
            </div>
          </div>
        )}

        {part && (
          <div className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
            <Building2 className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              This invoice also covers units outside your buildings. Only your buildings&apos; units and what they are
              billed are shown. Payments are for the whole invoice, so an administrator handles them.
            </p>
          </div>
        )}

        {/* KPI cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Amount due"
            value={ownerInvoiceMoney(invoice.balance)}
            sub={invoice.isOverdue ? "Past due date" : undefined}
            icon={CurrencyIcon}
            iconClass="bg-red-50 [&_svg]:text-red-600"
          />
          <StatCard
            label="Total"
            value={formatMoney(invoice.totalAmount)}
            sub={unitCountLabel(invoice.unitCount)}
            icon={CurrencyIcon}
            iconClass="bg-slate-100 [&_svg]:text-slate-600"
          />
          <StatCard
            label="Paid"
            value={ownerInvoiceMoney(invoice.paidAmount)}
            sub={part ? undefined : `${activePayments.length} payment${activePayments.length === 1 ? "" : "s"}`}
            icon={CurrencyIcon}
            iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
          />
          <StatCard
            label="Due date"
            value={formatOwnerInvoiceDate(invoice.dueDate)}
            sub={formatOwnerInvoicePeriod(invoice.periodStart, invoice.periodEnd)}
            icon={Calendar}
            iconClass="bg-blue-50 [&_svg]:text-blue-600"
          />
        </div>

        {/* Main content */}
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="min-w-0 space-y-6 lg:col-span-2">
            <Section
              title="Owner"
              description="Who is billed and their owner ledger"
              icon={UserRound}
              iconColor="text-blue-600"
              iconBg="bg-blue-50"
              headerGradient="bg-linear-to-r from-blue-50/50 to-white"
            >
              <dl>
                <DetailRow label="Owner" value={ownerName} />
                <DetailRow label="Email" value={invoice.owner.email} />
                <DetailRow label="Phone" value={invoice.owner.phone} />
                <DetailRow
                  label="Owner ledger balance"
                  value={
                    <span className={cn((invoice.ownerBalance ?? 0) < 0 && "text-red-700")}>
                      {ownerInvoiceMoney(invoice.ownerBalance)}
                    </span>
                  }
                />
                {!readOnly && canPay && (
                  <DetailRow
                    label="Usable from balance"
                    value={invoice.maxFromBalance == null ? "—" : `Up to ${formatMoney(invoice.maxFromBalance)}`}
                  />
                )}
              </dl>
            </Section>

            <Section
              title="Billing"
              description="Summary by unit type and rate, as on page 1 of the PDF"
              icon={Layers}
              iconColor="text-emerald-600"
              iconBg="bg-emerald-50"
              headerGradient="bg-linear-to-r from-emerald-50/50 to-white"
            >
              <dl>
                <DetailRow label="Invoice date" value={formatOwnerInvoiceDate(invoice.invoiceDate)} />
                <DetailRow
                  label="Period"
                  value={formatOwnerInvoicePeriod(invoice.periodStart, invoice.periodEnd)}
                />
                <DetailRow label="Due date" value={formatOwnerInvoiceDate(invoice.dueDate)} />
                <div className="border-b border-slate-100 py-3">
                  <dt className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                    Charges
                  </dt>
                  <dd className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full min-w-[420px] text-sm">
                      <thead className="bg-slate-50 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-4 py-2">Unit type</th>
                          <th className="px-4 py-2 text-right">Units</th>
                          <th className="px-4 py-2 text-right">Rate</th>
                          <th className="px-4 py-2 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {invoice.summary.rows.map((r) => (
                          <tr key={`${r.unitTypeName}-${r.rate}`} className="border-t border-slate-100">
                            <td className="px-4 py-2.5">
                              <p className="font-medium text-slate-800">{r.unitTypeName}</p>
                              <p className="text-[11px] text-slate-400">{r.description}</p>
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{r.units}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                              {formatMoney(r.rate)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                              {formatMoney(r.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                          <td className="px-4 py-2.5">Total</td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right">
                            {unitCountLabel(invoice.summary.totalUnits)}
                          </td>
                          <td />
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            {formatMoney(invoice.summary.totalAmount)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </dd>
                </div>
                <DetailRow label="Total" value={formatMoney(invoice.totalAmount)} />
                {invoice.notes ? <DetailRow label="Notes" value={invoice.notes} /> : null}
              </dl>
            </Section>

            <Section
              title="Units billed"
              description={`${unitCountLabel(invoice.unitCount)} in ${buildingCount} building${buildingCount === 1 ? "" : "s"}`}
              icon={Building2}
              iconColor="text-sky-600"
              iconBg="bg-sky-50"
              headerGradient="bg-linear-to-r from-sky-50/50 to-white"
              badge={invoice.unitCount}
              flush
            >
              <UnitsByBuilding lines={invoice.lines} />
            </Section>

            <Section
              title="Payment History"
              description={
                payments.length > 0
                  ? `${payments.length} payment(s) recorded`
                  : "Cash & bank payments or payments from the owner ledger"
              }
              icon={CreditCard}
              iconColor="text-purple-600"
              iconBg="bg-purple-50"
              headerGradient="bg-linear-to-r from-purple-50/50 to-white"
              badge={payments.length > 0 ? payments.length : undefined}
            >
              {payments.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center">
                  <Wallet className="mb-2 h-6 w-6 text-slate-300" />
                  <p className="text-sm font-medium text-slate-600">{part ? "Payments are not shown" : "No payments yet"}</p>
                  {canPay && (
                    <Button size="sm" variant="outline" className="mt-3" onClick={() => setPayOpen(true)}>
                      <CreditCard className="mr-1.5 h-4 w-4" />
                      Record payment
                    </Button>
                  )}
                </div>
              ) : (
                <ul className="space-y-2">
                  {payments.map((p) => (
                    <li
                      key={p.id}
                      className={cn(
                        "flex flex-col gap-3 rounded-lg border border-slate-100 bg-linear-to-r from-slate-50 to-white px-4 py-3 text-sm transition-colors hover:border-slate-200 sm:flex-row sm:items-center sm:justify-between",
                        p.isCancelled && "opacity-70",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              "font-mono font-semibold text-sky-700",
                              p.isCancelled && "text-slate-400 line-through",
                            )}
                          >
                            {p.receiptNumber}
                          </span>
                          <PaymentSourcePill payment={p} />
                          {p.isCancelled && (
                            <StatusPill
                              label="Cancelled"
                              tone="bg-slate-100 text-slate-500 ring-1 ring-slate-400/15"
                            />
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {formatOwnerInvoiceDate(p.paidAt)}
                          {p.reference ? ` · Ref ${p.reference}` : ""}
                          {p.recordedBy ? ` · by ${p.recordedBy.name}` : ""} · Outstanding after{" "}
                          {formatMoney(p.invoiceBalanceAfter)}
                        </p>
                        {p.isCancelled && p.cancelReason && (
                          <p className="mt-0.5 text-xs text-slate-500">Reason: {p.cancelReason}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                        <span
                          className={cn(
                            "text-base font-bold tabular-nums text-emerald-700",
                            p.isCancelled && "text-slate-400 line-through",
                          )}
                        >
                          {formatMoney(p.amount)}
                        </span>
                        <OwnerPaymentActionIcons
                          payment={p}
                          readOnly={readOnly}
                          pdfContextEndpoint={pdfContextEndpoint}
                          onSend={setReceiptToSend}
                          onCancel={setPaymentToCancel}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            <Section
              title="Quick Actions"
              icon={Zap}
              iconColor="text-indigo-600"
              iconBg="bg-indigo-50"
              headerGradient="bg-linear-to-r from-indigo-50/50 to-white"
            >
              <div className="flex flex-col gap-2.5">
                <Button variant="outline" className="justify-start" onClick={() => setPreviewOpen(true)}>
                  <Eye className="mr-2 h-4 w-4 text-indigo-500" />
                  Preview Invoice
                </Button>
                <DownloadOwnerInvoicePdfButton
                  invoice={invoice}
                  className="justify-start"
                  label="Download PDF"
                  pdfContextEndpoint={pdfContextEndpoint}
                />
                <Button variant="outline" className="justify-start" onClick={() => window.print()}>
                  <Printer className="mr-2 h-4 w-4 text-slate-500" />
                  Print Invoice
                </Button>
                {canSend && (
                  <Button
                    variant="outline"
                    className="justify-start border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                    onClick={() => setSendOpen(true)}
                  >
                    <Send className="mr-2 h-4 w-4" />
                    Send to Owner
                  </Button>
                )}
                {canPay && (
                  <Button
                    className="justify-start bg-linear-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500"
                    onClick={() => setPayOpen(true)}
                  >
                    <CreditCard className="mr-2 h-4 w-4" />
                    Record Payment
                  </Button>
                )}
                {canCancel && (
                  <Button
                    variant="destructive"
                    className="justify-start"
                    disabled={cancelInvoice.isPending}
                    onClick={requestCancel}
                  >
                    <Ban className="mr-2 h-4 w-4" />
                    Cancel Invoice
                  </Button>
                )}
                {!readOnly && (
                  <Button variant="ghost" className="justify-start" asChild>
                    <Link href={`/dashboard/admin/owners/${invoice.owner.id}?tab=invoices`}>
                      <UserRound className="mr-2 h-4 w-4 text-slate-500" />
                      Owner profile
                    </Link>
                  </Button>
                )}
                <Button variant="ghost" className="justify-start" asChild>
                  <Link href={listHref}>
                    <FileText className="mr-2 h-4 w-4 text-slate-500" />
                    All Owner Invoices
                  </Link>
                </Button>
              </div>
            </Section>

            <Section
              title="Collection"
              description={part ? "Not shown for part of an invoice" : `${paidPct.toFixed(0)}% collected`}
              icon={CurrencyIcon}
              iconColor="text-emerald-600"
              iconBg="bg-emerald-50"
              headerGradient="bg-linear-to-r from-emerald-50/50 to-white"
            >
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-linear-to-r from-emerald-400 to-emerald-500 transition-all duration-500"
                  style={{ width: `${paidPct}%` }}
                />
              </div>
              <dl className="mt-3">
                <DetailRow label="Billed" value={formatMoney(invoice.totalAmount)} />
                <DetailRow
                  label="Paid"
                  value={<span className="text-emerald-700">{ownerInvoiceMoney(invoice.paidAmount)}</span>}
                />
                <DetailRow
                  label="Outstanding"
                  value={
                    <span className={cn((invoice.balance ?? 0) > 0 && !cancelled ? "text-amber-700" : "text-slate-500")}>
                      {ownerInvoiceMoney(invoice.balance)}
                    </span>
                  }
                />
              </dl>
            </Section>
          </div>
        </div>
      </div>

      {!previewOpen && (
        <PrintRoot>
          <OwnerInvoicePrintDocument invoice={invoice} pdfContextEndpoint={pdfContextEndpoint} />
        </PrintRoot>
      )}

      <OwnerInvoicePreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        invoice={invoice}
        readOnly={readOnly}
      />

      {!readOnly && (
        <>
          <RecordOwnerPaymentDialog open={payOpen} onOpenChange={setPayOpen} invoice={invoice} />
          <CancelWithReasonDialog
            open={cancelOpen}
            onOpenChange={setCancelOpen}
            title={`Cancel ${invoice.invoiceNumber}?`}
            description="Owner invoices are cancelled, never deleted. The owner can then be invoiced again for this month."
            confirmLabel="Cancel owner invoice"
            pending={cancelInvoice.isPending}
            onConfirm={(reason) => cancelInvoice.mutate(reason)}
          />
          <OwnerSendDialog open={sendOpen} onOpenChange={setSendOpen} kind="invoice" invoice={invoice} />
          <OwnerPaymentDialogs
            sendTarget={receiptToSend}
            cancelTarget={paymentToCancel}
            onCloseSend={() => setReceiptToSend(null)}
            onCloseCancel={() => setPaymentToCancel(null)}
          />
        </>
      )}
    </div>
  );
}
