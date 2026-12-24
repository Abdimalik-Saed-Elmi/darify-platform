"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  CalendarRange,
  Clock,
  FileText,
  History,
  PlusIcon,
  Sparkles,
  TrendingUp,
} from "lucide-react";

import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { DataTable } from "@/components/ui/data-table";
import { COMPACT_TABLE_CLASS, STICKY_LAST_COLUMN_CLASS } from "@/components/ui/data-table-cells";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import {
  formatPeriodMonth,
  monthKey,
  ownerInvoiceKeys,
  toDayInput,
  type OwnerInvoiceRow,
} from "@/lib/owner-invoices";
import { StatCard } from "../../_components/StatCard";
import { BreakdownCard } from "../../invoices/_components/InvoiceStatCards";
import { getOwnerInvoiceColumns } from "./OwnerInvoiceColumns";
import { OwnerInvoiceListToolbar } from "./OwnerInvoiceListToolbar";
import { OwnerInvoiceRowDialogs, useOwnerInvoiceRowActions } from "./OwnerInvoiceRowDialogs";
import { fetchAllOwnerInvoices } from "./owner-invoice-queries";

const BASE = "/dashboard/admin/financial/owner-invoices";
const detailHref = (id: string) => `${BASE}/${id}`;

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function yearOptions() {
  const y = new Date().getFullYear();
  return [y - 1, y, y + 1].map((year) => ({ value: String(year), label: String(year) }));
}

function matchesStatus(row: OwnerInvoiceRow, status: string): boolean {
  switch (status) {
    case "_all":
      return true;
    case "UNPAID":
      return row.status === "PENDING" || row.status === "PARTIALLY_PAID" || row.status === "OVERDUE";
    case "OVERDUE":
      return row.isOverdue || row.status === "OVERDUE";
    default:
      return row.status === status;
  }
}

function matchesSearch(row: OwnerInvoiceRow, q: string): boolean {
  if (!q) return true;
  return [row.invoiceNumber, row.owner.name, row.owner.email, row.owner.phone ?? ""].some((v) =>
    v.toLowerCase().includes(q),
  );
}

/**
 * What the rows bill, and what is paid and owed on them. A row whose paid amount or balance is left out (a manager's
 * part of an Owner Invoice) leaves the card's figure out too: a sum without it would read as less than is paid or owed.
 */
function money(rows: OwnerInvoiceRow[]) {
  const sum = (of: (r: OwnerInvoiceRow) => number | null) =>
    rows.some((r) => of(r) == null) ? null : round2(rows.reduce((s, r) => s + (of(r) ?? 0), 0));
  return {
    billed: round2(rows.reduce((s, r) => s + r.totalAmount, 0)),
    paid: sum((r) => r.paidAmount),
    outstanding: sum((r) => r.balance),
  };
}

/** Financial → Owner Invoices — same layout as tenant Invoices (List.tsx). */
export function OwnerInvoiceList() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [tab, setTab] = useState<"active" | "cancelled">("active");
  const [status, setStatus] = useState("_all");
  const [ownerId, setOwnerId] = useState("_all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [billingMonth, setBillingMonth] = useState("_all");
  const [billingYear, setBillingYear] = useState(String(new Date().getFullYear()));
  const [dueDateFrom, setDueDateFrom] = useState("");
  const [dueDateTo, setDueDateTo] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim().toLowerCase()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const urlStatus = searchParams.get("status");
    if (urlStatus && ["UNPAID", "OVERDUE", "PARTIALLY_PAID", "PAID"].includes(urlStatus)) {
      setStatus(urlStatus);
    }
    if (searchParams.get("tab") === "cancelled") {
      setTab("cancelled");
      setStatus("_all");
    }
  }, [searchParams]);

  const serverParams = useMemo(
    () => ({
      month: billingMonth !== "_all" ? `${billingYear}-${billingMonth}` : undefined,
      status: tab === "cancelled" ? "CANCELLED" : undefined,
    }),
    [billingMonth, billingYear, tab],
  );

  const { data: allRows = [], isLoading, error } = useQuery({
    queryKey: ownerInvoiceKeys.list({ ...serverParams, all: true }),
    queryFn: () => fetchAllOwnerInvoices(serverParams),
    staleTime: 15 * 1000,
  });

  const owners = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of allRows) map.set(r.owner.id, r.owner.name);
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allRows]);

  const filteredRows = useMemo(
    () =>
      allRows.filter((r) => {
        if (tab === "active" && r.status === "CANCELLED") return false;
        if (tab === "active" && !matchesStatus(r, status)) return false;
        if (ownerId !== "_all" && r.owner.id !== ownerId) return false;
        const due = toDayInput(r.dueDate);
        if (dueDateFrom && due < dueDateFrom) return false;
        if (dueDateTo && due > dueDateTo) return false;
        return matchesSearch(r, debouncedSearch);
      }),
    [allRows, tab, status, ownerId, dueDateFrom, dueDateTo, debouncedSearch],
  );

  const stats = useMemo(() => {
    const live = filteredRows.filter((r) => r.status !== "CANCELLED");
    const thisMonth = monthKey();
    const current = live.filter((r) => r.periodKey >= thisMonth);
    const earlier = live.filter((r) => r.periodKey < thisMonth);
    return {
      total: filteredRows.length,
      unpaid: live.filter((r) => matchesStatus(r, "UNPAID")).length,
      overdue: live.filter((r) => matchesStatus(r, "OVERDUE")).length,
      partiallyPaid: live.filter((r) => r.status === "PARTIALLY_PAID").length,
      paid: live.filter((r) => r.status === "PAID").length,
      units: live.reduce((s, r) => s + r.unitCount, 0),
      current: money(current),
      earlier: money(earlier),
      all: money(live),
    };
  }, [filteredRows]);

  const { state: actionState, onAction, onClose } = useOwnerInvoiceRowActions();
  const columns = useMemo(
    () => getOwnerInvoiceColumns({ detailHref, onAction }),
    // onAction only sets state, so it never needs to rebuild the columns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const handleTabChange = (next: string) => {
    const value = next === "cancelled" ? "cancelled" : "active";
    setTab(value);
    setStatus("_all");
    router.replace(value === "cancelled" ? `${BASE}?tab=cancelled` : BASE);
  };

  const applyDueThisMonth = () => {
    const [y, m] = monthKey().split("-").map(Number);
    const last = new Date(y, m, 0).getDate();
    setDueDateFrom(`${y}-${String(m).padStart(2, "0")}-01`);
    setDueDateTo(`${y}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}`);
  };

  const clearAllFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setBillingMonth("_all");
    setBillingYear(String(new Date().getFullYear()));
    setStatus("_all");
    setOwnerId("_all");
    setDueDateFrom("");
    setDueDateTo("");
  };

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-12 text-center">
        <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-destructive/10">
          <AlertTriangle className="size-6 text-destructive" />
        </div>
        <h3 className="text-sm font-semibold">Error loading owner invoices</h3>
        <p className="mt-1 text-sm text-muted-foreground">{(error as Error).message}</p>
      </div>
    );
  }

  const filtered =
    debouncedSearch !== "" ||
    status !== "_all" ||
    ownerId !== "_all" ||
    billingMonth !== "_all" ||
    Boolean(dueDateFrom || dueDateTo);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Owner Invoices</h1>
          <p className="max-w-xl text-sm text-muted-foreground">
            Monthly owner service charge billed to owners per unit — separate from tenant invoices.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`${BASE}/generate`}>
              <Sparkles />
              Generate for month
            </Link>
          </Button>
          <Button size="sm" asChild>
            <Link href={`${BASE}/new`}>
              <PlusIcon />
              New Owner Invoice
            </Link>
          </Button>
        </div>
      </div>

      {!isLoading && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Total"
              value={stats.total}
              sub={`${stats.units} unit${stats.units === 1 ? "" : "s"} billed`}
              icon={FileText}
              tone="default"
            />
            <StatCard
              label="Unpaid"
              value={stats.unpaid}
              sub={stats.overdue > 0 ? `${stats.overdue} overdue` : "Pending + partially paid"}
              icon={Clock}
              tone={stats.overdue > 0 ? "overdue" : "pending"}
            />
            <StatCard
              label="Partially paid"
              value={stats.partiallyPaid}
              icon={CurrencyIcon}
              tone="partial"
            />
            <StatCard label="Paid" value={stats.paid} icon={TrendingUp} tone="paid" />
          </div>

          <h2 className="text-sm font-semibold text-slate-700">Financial Breakdown</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <BreakdownCard
              title={`${formatPeriodMonth(monthKey())} & upcoming`}
              icon={CalendarClock}
              billed={stats.current.billed}
              paid={stats.current.paid}
              outstanding={stats.current.outstanding}
              accent="sky"
            />
            <BreakdownCard
              title="Earlier months"
              icon={History}
              billed={stats.earlier.billed}
              paid={stats.earlier.paid}
              outstanding={stats.earlier.outstanding}
              accent="violet"
            />
            <BreakdownCard
              title="Total"
              icon={CurrencyIcon}
              billed={stats.all.billed}
              paid={stats.all.paid}
              outstanding={stats.all.outstanding}
              accent="emerald"
            />
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
        <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <Tabs value={tab} onValueChange={handleTabChange}>
            <TabsList>
              <TabsTrigger value="active" className="gap-1.5">
                <FileText className="size-3.5" />
                Active
              </TabsTrigger>
              <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <OwnerInvoiceListToolbar
          tab={tab}
          searchInput={searchInput}
          onSearchInputChange={setSearchInput}
          billingMonth={billingMonth}
          billingYear={billingYear}
          onBillingMonthChange={setBillingMonth}
          onBillingYearChange={setBillingYear}
          status={status}
          onStatusChange={setStatus}
          ownerId={ownerId}
          onOwnerIdChange={setOwnerId}
          owners={owners}
          dueDateFrom={dueDateFrom}
          dueDateTo={dueDateTo}
          onDueDateFromChange={setDueDateFrom}
          onDueDateToChange={setDueDateTo}
          onApplyDueThisMonth={applyDueThisMonth}
          onClearAll={clearAllFilters}
          yearOptions={yearOptions()}
        />

        {isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="mb-4 flex size-16 items-center justify-center rounded-xl bg-muted">
              <FileText className="size-8 text-muted-foreground" />
            </div>
            <h2 className="text-base font-semibold">
              {tab === "cancelled"
                ? "No cancelled owner invoices"
                : filtered && allRows.length > 0
                  ? "No matching owner invoices"
                  : "No owner invoices found"}
            </h2>
            <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
              {tab === "cancelled"
                ? "Cancelled owner invoices will appear here."
                : filtered
                  ? "Try adjusting your filters to find owner invoices."
                  : "Create one for an owner, or generate them for every owner in a month."}
            </p>
            {tab === "active" && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <Button size="sm" asChild>
                  <Link href={`${BASE}/generate`}>
                    <CalendarRange />
                    Generate for month
                  </Link>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link href={`${BASE}/new`}>
                    <PlusIcon />
                    New owner invoice
                  </Link>
                </Button>
              </div>
            )}
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={filteredRows}
            variant="clean"
            tableClassName={`${COMPACT_TABLE_CLASS} ${STICKY_LAST_COLUMN_CLASS}`}
            hideToolbar
            paginationResetKey={`${debouncedSearch}|${status}|${ownerId}|${tab}`}
            getRowId={(r) => r.id}
            getRowHref={(row) => detailHref(row.id)}
          />
        )}
      </div>

      <OwnerInvoiceRowDialogs state={actionState} onClose={onClose} />
    </div>
  );
}
