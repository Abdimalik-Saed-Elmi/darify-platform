"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { ColumnDef } from "@tanstack/react-table";
import { ArrowUpRight, Users, Wallet } from "lucide-react";

import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusPill } from "@/components/ui/data-table-cells";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { ownerLedgerTypeLabel } from "@/lib/owner-ledger";
import { cn } from "@/lib/utils";
import { StatCard } from "../_components/StatCard";
import { formatMoney as formatCompanyMoney } from "@/lib/money";

type RecentTx = {
  id: string;
  type: string;
  amount: number;
  /** Left out for a manager: it counts the Owner's other Buildings. */
  runningBalance?: number;
  note: string | null;
  createdAt: string;
};

type OwnerPaymentRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  /** null for a manager when the owner has units outside his buildings. */
  balance: number | null;
  unitCount: number;
  recentTransactions: RecentTx[];
};


/** An amount, or a dash for one that is not given. */
function formatMoney(n: number | null) {
  return n == null ? "—" : formatCompanyMoney(n);
}

export default function OwnerPaymentsPage() {
  const [search, setSearch] = useState("");

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["owner-payments", search],
    queryFn: async () => {
      const params = new URLSearchParams({ page: "1", limit: "100" });
      if (search.trim()) params.set("search", search.trim());
      const res = await apiFetch<OwnerPaymentRow[]>(
        `/api/v1/admin/financial/owner-payments?${params}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const totals = useMemo(() => {
    // A total that would leave out a balance that is not given is not shown.
    const given = rows.flatMap((r) => (r.balance == null ? [] : [r.balance]));
    const complete = given.length === rows.length;
    return {
      owners: rows.length,
      balance: complete ? given.reduce((s, b) => s + b, 0) : null,
      withBalance: complete ? given.filter((b) => b > 0).length : null,
    };
  }, [rows]);

  const columns: ColumnDef<OwnerPaymentRow>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Owner",
        cell: ({ row }) => (
          <div>
            <Link
              href={`/dashboard/admin/owners/${row.original.id}`}
              className="font-medium text-teal-700 hover:underline"
            >
              {row.original.name}
            </Link>
            <p className="text-xs text-slate-500">{row.original.email}</p>
          </div>
        ),
      },
      {
        accessorKey: "balance",
        header: "Balance",
        cell: ({ row }) => (
          <span
            className={cn(
              "font-semibold tabular-nums",
              row.original.balance == null ? "text-slate-500" : row.original.balance >= 0 ? "text-teal-700" : "text-red-600",
            )}
          >
            {formatMoney(row.original.balance)}
          </span>
        ),
      },
      {
        accessorKey: "unitCount",
        header: "Units",
        cell: ({ row }) => (
          <span className="text-sm text-slate-700">{row.original.unitCount}</span>
        ),
      },
      {
        id: "recent",
        header: "Recent",
        cell: ({ row }) => {
          const tx = row.original.recentTransactions[0];
          if (!tx)
            return <span className="text-sm text-slate-400">No activity</span>;
          return (
            <div className="space-y-1 text-sm">
              <StatusPill
                label={ownerLedgerTypeLabel(tx.type)}
                tone="bg-slate-100 text-slate-600 ring-1 ring-slate-400/15"
              />
              <p className="tabular-nums text-slate-700">
                {formatMoney(tx.amount)}
              </p>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              asChild
              size="sm"
              variant="outline"
              className="border-slate-200"
            >
              <Link href={`/dashboard/admin/owners/${row.original.id}`}>
                Profile
                <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  if (error) {
    return (
      <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {(error as Error).message}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Owner Payments
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Owner Ledger balances, recent activity (rent income, fees, owner charges, top-ups and payouts), and profile links.
            </p>
          </div>
          <Link
            href="/dashboard/admin/unit-assignments"
            className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Unit fee settings
          </Link>
        </div>

        {!isLoading && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <StatCard
              label="Owners"
              value={totals.owners}
              icon={Users}
              iconClass="bg-slate-100 [&_svg]:text-slate-600"
            />
            <StatCard
              label="Total balances"
              value={formatMoney(totals.balance)}
              icon={Wallet}
              iconClass="bg-teal-50 [&_svg]:text-teal-600"
            />
            <StatCard
              label="With credit"
              value={totals.withBalance ?? "—"}
              icon={Wallet}
              iconClass="bg-emerald-50 [&_svg]:text-emerald-600"
            />
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 bg-linear-to-r from-slate-50 to-white p-4">
            <div className="max-w-sm space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Search
              </Label>
              <Input
                placeholder="Search owners…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-white"
              />
            </div>
          </div>
          {isLoading ? (
            <div className="p-6">
              <DataTableSkeleton />
            </div>
          ) : (
            <DataTable
              columns={columns}
              data={rows}
              variant="clean"
              getRowHref={(row) => `/dashboard/admin/owners/${row.id}`}
            />
          )}
        </div>
      </div>
    </main>
  );
}
